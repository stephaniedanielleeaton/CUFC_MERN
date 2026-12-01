import axios from 'axios';
import { IM2Service, M2AddPersonContext, M2AddPersonData, M2RequestDiagnostics, M2RequestError } from './IM2Service';
import { 
  M2ClubTournamentsResponse,
  M2ClubResponse, 
  M2AddPersonRequest,
  mapM2ClubTournamentsToDto,
  mapM2ClubToDto,
} from './m2Types';
import { TournamentDetailDto, ClubDto } from '../../dto';
import { env } from '../../../../config/env';
import { m2RequestLogService } from './M2RequestLogService';

export class M2ServiceLive implements IM2Service {
  private readonly requestTimeoutMs = 30_000;
  private token: string | null = null;
  private tokenExpiry: number | null = null;

  private async getToken(): Promise<string> {
    if (this.token && this.tokenExpiry && (this.tokenExpiry - Date.now() > 300000)) {
      return this.token;
    }

    const response = await axios.post(env.M2_AUTH_URL, {
      client_id: env.M2_CLIENT_ID,
      client_secret: env.M2_CLIENT_SECRET,
      audience: env.M2_AUDIENCE,
      grant_type: 'client_credentials'
    }, { timeout: this.requestTimeoutMs });

    const accessToken = response.data.access_token;
    if (!accessToken) {
      const error = new Error('No access token received from Auth0') as Error & { response?: unknown };
      error.response = response;
      throw error;
    }
    this.token = accessToken;
    this.tokenExpiry = Date.now() + (response.data.expires_in * 1000);
    return accessToken;
  }

  async getClubTournaments(): Promise<TournamentDetailDto[]> {
    const response = await axios.get<M2ClubTournamentsResponse[]>(
      `${env.M2_BASE_URL}/tournament/public/clubwithevents/${env.M2_CLUB_ID}`
    );
    return response.data.map((t) => mapM2ClubTournamentsToDto(t));
  }

  async getTournament(tournamentId: number): Promise<TournamentDetailDto | null> {
    const tournaments = await this.getClubTournaments();
    return tournaments.find((t) => t.m2TournamentId === tournamentId) ?? null;
  }

  async getAllClubs(): Promise<ClubDto[]> {
    const token = await this.getToken();
    const response = await axios.get<M2ClubResponse[]>(`${env.M2_BASE_URL}/club/`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    return response.data.map(mapM2ClubToDto);
  }

  async addPersonToEvent(eventId: number, person: M2AddPersonData, context?: M2AddPersonContext): Promise<void> {
    const request: M2AddPersonRequest = {
      Email: person.email,
      DisplayName: person.displayName,
      FirstName: person.firstName,
      LastName: person.lastName,
      ClubId: person.clubId,
    };
    const targetUrl = `${env.M2_BASE_URL}/event/${eventId}/addPersonFromThirdParty`;
    const operationStartedAt = Date.now();
    let token: string;

    try {
      token = await this.getToken();
    } catch (error) {
      // Auth failures never reach the event-registration endpoint at all, so there's no
      // M2 request/response pair to log here - this is surfaced via the admin failure
      // email instead (see TournamentRegistrationNotificationService).
      throw this.createRequestError(error, {
        targetRequest: {
          method: 'POST',
          url: targetUrl,
          body: request as unknown as Record<string, unknown>,
        },
        failedRequest: { method: 'POST', url: env.M2_AUTH_URL },
        phase: 'authentication',
        m2RequestSent: false,
        startedAt: operationStartedAt,
      });
    }

    const postStartedAt = Date.now();
    try {
      const response = await axios.post(
        targetUrl,
        request,
        {
          headers: { Authorization: `Bearer ${token}` },
          timeout: this.requestTimeoutMs,
        }
      );
      await m2RequestLogService.logAddPersonToEventAttempt({
        m2EventId: eventId,
        eventName: context?.eventName,
        registrantId: context?.registrantId,
        request: { method: 'POST', url: targetUrl, body: request },
        startedAt: postStartedAt,
        completedAt: Date.now(),
        responseReceived: true,
        response: {
          status: response.status,
          statusText: response.statusText,
          headers: this.getSafeResponseHeaders(response.headers),
          body: response.data,
        },
      });
    } catch (error) {
      const requestError = this.createRequestError(error, {
        targetRequest: {
          method: 'POST',
          url: targetUrl,
          body: request as unknown as Record<string, unknown>,
        },
        failedRequest: { method: 'POST', url: targetUrl },
        phase: 'event-registration',
        m2RequestSent: true,
        startedAt: postStartedAt,
      });
      const { diagnostics } = requestError;
      await m2RequestLogService.logAddPersonToEventAttempt({
        m2EventId: eventId,
        eventName: context?.eventName,
        registrantId: context?.registrantId,
        request: diagnostics.targetRequest,
        startedAt: postStartedAt,
        completedAt: Date.now(),
        responseReceived: diagnostics.responseReceived,
        response: diagnostics.response,
        error: diagnostics.error,
      });
      throw requestError;
    }
  }

  private createRequestError(
    error: unknown,
    request: Pick<M2RequestDiagnostics, 'targetRequest' | 'failedRequest' | 'phase' | 'm2RequestSent'> & { startedAt: number },
  ): M2RequestError {
    const axiosError = axios.isAxiosError(error) ? error : undefined;
    const errorResponse = error && typeof error === 'object' && 'response' in error
      ? (error as { response?: { status?: number; statusText?: string; headers?: unknown; data?: unknown } }).response
      : undefined;
    const response = axiosError?.response ?? errorResponse;
    const headers = this.getSafeResponseHeaders(response?.headers);
    const errorMessage = error instanceof Error ? error.message : String(error);
    const completedAt = Date.now();
    const diagnostics: M2RequestDiagnostics = {
      ...request,
      startedAt: new Date(request.startedAt).toISOString(),
      completedAt: new Date(completedAt).toISOString(),
      durationMs: completedAt - request.startedAt,
      responseReceived: response !== undefined,
      ...(response ? {
        response: {
          status: response.status,
          statusText: response.statusText,
          headers,
          body: response.data,
        },
      } : {}),
      error: {
        name: error instanceof Error ? error.name : 'UnknownError',
        message: errorMessage,
        ...(axiosError?.code ? { code: axiosError.code } : {}),
      },
    };

    return new M2RequestError(errorMessage, diagnostics);
  }

  private getSafeResponseHeaders(headers: unknown): Record<string, string> {
    if (!headers || typeof headers !== 'object') return {};

    const usefulHeaders = new Set([
      'content-type',
      'date',
      'x-request-id',
      'request-id',
      'x-correlation-id',
      'traceparent',
      'cf-ray',
    ]);
    const safeHeaders: Record<string, string> = {};

    for (const [name, value] of Object.entries(headers)) {
      const normalizedName = name.toLowerCase();
      if (usefulHeaders.has(normalizedName) && value !== undefined) {
        safeHeaders[normalizedName] = String(value);
      }
    }

    return safeHeaders;
  }
}
