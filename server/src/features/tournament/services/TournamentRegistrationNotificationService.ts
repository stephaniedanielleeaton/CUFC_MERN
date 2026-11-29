import { emailService } from '../../../services/emailService';
import { env } from '../../../config/env';
import { RegistrantDetailDto } from '../dto';
import { M2RequestDiagnostics } from './meyerSquared/IM2Service';

interface AlertEmailSender {
  sendAlertEmail(to: string, subject: string, htmlContent: string): Promise<boolean>;
}

export interface M2EventPostResult {
  eventId: number;
  eventName: string;
  succeeded: boolean;
  error?: unknown;
  diagnostics?: M2RequestDiagnostics;
}

export class TournamentRegistrationNotificationService {
  constructor(
    private readonly alertEmailSender: AlertEmailSender = emailService,
    private readonly adminInbox: string | undefined = env.EMAIL_ACCOUNT,
  ) {}

  async sendM2RegistrationReport(
    registrant: RegistrantDetailDto,
    eventResults: M2EventPostResult[],
  ): Promise<void> {
    try {
      const failedEvents = eventResults.filter(result => !result.succeeded);
      console.error(
        `[RegistrationService] M2 registration report for registrant ${registrant.id} (tournament: ${registrant.tournamentName}): ${failedEvents.length} event post(s) failed`
      );

      if (!this.adminInbox) {
        console.error('[TournamentRegistrationNotificationService] No EMAIL_ACCOUNT configured; cannot send M2 registration report');
        return;
      }

      const eventsList = eventResults
        .map(result => {
          const outcome = result.succeeded ? 'SUCCEEDED' : 'FAILED';
          const error = result.succeeded
            ? ''
            : `<br/><strong>Error:</strong> ${this.escapeHtml(this.getM2ErrorDetails(result.error)).replaceAll('\n', '<br/>')}`;
          const diagnostics = result.diagnostics
            ? `<p><strong>HTTP diagnostics:</strong></p><pre style="white-space: pre-wrap; overflow-wrap: anywhere;">${this.escapeHtml(this.stringifyDiagnostics(result.diagnostics))}</pre>`
            : '<p>HTTP diagnostics were unavailable; the M2 request may not have been attempted.</p>';
          return `<li><strong>${outcome}:</strong> ${this.escapeHtml(result.eventName)} (M2 event ${result.eventId})${error}${diagnostics}</li>`;
        })
        .join('');
      const failedEventNotice = failedEvents.length > 0
        ? '<p>Some M2 requests did not return success. A timeout or lost network response can occur after M2 has saved a registration; verify the event in M2 before manually adding anyone.</p>'
        : '';
      const emailContent = `
        <div style="font-family: Arial, sans-serif; color: #111827; line-height: 1.5;">
          <h2>Meyer Squared registration report — admin action required</h2>
          <p>The participant was marked as paid. Review the event outcomes and resolve any failures.</p>
          <p>
            <strong>Tournament:</strong> ${this.escapeHtml(registrant.tournamentName)}<br/>
            <strong>Registrant ID:</strong> ${this.escapeHtml(registrant.id)}<br/>
            ${this.renderRegistrantIdentity(registrant)}
            <strong>Payment ID:</strong> ${this.escapeHtml(registrant.paymentId)}<br/>
            <strong>Square Order ID:</strong> ${this.escapeHtml(registrant.squareOrderId || 'N/A')}
          </p>
          <p><strong>M2 event posting outcomes:</strong></p>
          <ul>${eventsList}</ul>
          ${failedEventNotice}
        </div>
      `;

      await this.deliverAlert(
        `[Action required] Meyer Squared registration report - ${registrant.tournamentName}`,
        emailContent,
        'M2 registration report'
      );
    } catch (errorWhileAlerting) {
      console.error('[TournamentRegistrationNotificationService] Failed to prepare M2 registration report:', errorWhileAlerting);
    }
  }

  async sendRegistrationAlert(registrant: RegistrantDetailDto): Promise<void> {
    try {
      if (!this.adminInbox) {
        console.warn('[TournamentRegistrationNotificationService] No EMAIL_ACCOUNT configured, skipping registration alert');
        return;
      }

      const eventsList = registrant.selectedEvents
        .map(event => `<li>${this.escapeHtml(event.eventName)}</li>`)
        .join('');
      const qualificationNote = registrant.isRequestedAlternativeQualification
        ? '<p><strong>Qualification Note:</strong> This registrant requested to use their URG or women&apos;s rating to qualify for a higher division.</p>'
        : '';
      const emailContent = `
        <div style="font-family: Arial, sans-serif; color: #111827; line-height: 1.5;">
          <h2>New Tournament Registration</h2>
          <p><strong>Tournament:</strong> ${this.escapeHtml(registrant.tournamentName)}</p>
          <p>
            ${this.renderRegistrantIdentity(registrant)}
            <strong>Phone:</strong> ${this.escapeHtml(registrant.phoneNumber || 'N/A')}
          </p>
          <p><strong>Registered Events:</strong></p>
          <ul>${eventsList}</ul>
          ${qualificationNote}
          <p>
            <strong>Amount Paid:</strong> $${((registrant.amountPaidInCents || 0) / 100).toFixed(2)}<br/>
            <strong>Payment ID:</strong> ${this.escapeHtml(registrant.paymentId)}<br/>
            <strong>Square Order ID:</strong> ${this.escapeHtml(registrant.squareOrderId || 'N/A')}
          </p>
        </div>
      `;

      await this.deliverAlert(
        `New Registration - ${registrant.tournamentName}`,
        emailContent,
        'registration alert'
      );
    } catch (error) {
      console.error('[TournamentRegistrationNotificationService] Failed to prepare registration alert:', error);
    }
  }

  private renderRegistrantIdentity(registrant: RegistrantDetailDto): string {
    const clubAffiliation = registrant.clubAffiliation
      ? `${this.escapeHtml(registrant.clubAffiliation.name)} (M2 Club ID: ${registrant.clubAffiliation.m2ClubId})`
      : 'Not provided';

    return `
      <strong>Display Name:</strong> ${this.escapeHtml(registrant.displayName)}<br/>
      <strong>Legal Name (real name):</strong> ${this.escapeHtml(`${registrant.legalFirstName} ${registrant.legalLastName}`)}<br/>
      <strong>Email:</strong> ${this.escapeHtml(registrant.email)}<br/>
      <strong>Club Affiliation:</strong> ${clubAffiliation}<br/>
    `;
  }

  private async deliverAlert(subject: string, htmlContent: string, alertName: string): Promise<void> {
    if (!this.adminInbox) return;

    try {
      const sent = await this.alertEmailSender.sendAlertEmail(this.adminInbox, subject, htmlContent);
      if (!sent) {
        console.error(`[TournamentRegistrationNotificationService] Email service could not send the ${alertName}`);
      }
    } catch (error) {
      console.error(`[TournamentRegistrationNotificationService] Failed to send the ${alertName}:`, error);
    }
  }

  private getM2ErrorDetails(error: unknown): string {
    if (error instanceof Error) {
      const response = (error as Error & { response?: { status?: unknown; data?: unknown } }).response;
      if (!response) return error.message;

      let responseData: string;
      try {
        responseData = typeof response.data === 'string'
          ? response.data
          : JSON.stringify(response.data) ?? String(response.data);
      } catch {
        responseData = String(response.data);
      }

      return [
        error.message,
        response.status === undefined ? undefined : `HTTP status: ${response.status}`,
        responseData ? `Response: ${responseData}` : undefined,
      ].filter(Boolean).join('\n');
    }

    if (typeof error === 'object' && error !== null) {
      try {
        return JSON.stringify(error) ?? String(error);
      } catch {
        return String(error);
      }
    }
    return String(error);
  }

  private stringifyDiagnostics(diagnostics: M2RequestDiagnostics): string {
    try {
      const serialized = JSON.stringify(diagnostics, null, 2);
      const maxLength = 20_000;
      return serialized.length > maxLength
        ? `${serialized.slice(0, maxLength)}\n...[diagnostics truncated]`
        : serialized;
    } catch (error) {
      return `Unable to serialize request diagnostics: ${this.getM2ErrorDetails(error)}`;
    }
  }

  private escapeHtml(input: string | undefined | null): string {
    if (!input) return '';
    return input
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }
}

export const tournamentRegistrationNotificationService = new TournamentRegistrationNotificationService();
