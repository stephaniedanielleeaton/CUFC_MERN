import { TournamentDetailDto, ClubDto } from '../../dto';

export interface M2AddPersonData {
  email: string;
  displayName: string;
  firstName: string;
  lastName: string;
  clubId?: number;
}

export interface M2AddPersonContext {
  registrantId?: string;
  eventName?: string;
}

export interface M2RequestDiagnostics {
  targetRequest: {
    method: 'POST';
    url: string;
    body: Record<string, unknown>;
  };
  failedRequest: {
    method: 'POST';
    url: string;
  };
  phase: 'authentication' | 'event-registration';
  m2RequestSent: boolean;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  responseReceived: boolean;
  response?: {
    status?: number;
    statusText?: string;
    headers: Record<string, string>;
    body?: unknown;
  };
  error: {
    name: string;
    message: string;
    code?: string;
  };
}

export class M2RequestError extends Error {
  constructor(message: string, public readonly diagnostics: M2RequestDiagnostics) {
    super(message);
    this.name = 'M2RequestError';
  }
}

export interface IM2Service {
  getClubTournaments(): Promise<TournamentDetailDto[]>;
  getTournament(tournamentId: number): Promise<TournamentDetailDto | null>;
  getAllClubs(): Promise<ClubDto[]>;
  addPersonToEvent(eventId: number, person: M2AddPersonData, context?: M2AddPersonContext): Promise<void>;
}
