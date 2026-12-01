import { getM2Service, IM2Service, M2AddPersonData, M2RequestError } from './meyerSquared';
import { tournamentService } from './TournamentService';
import { tournamentSquareService } from './TournamentSquareService';
import { tournamentDAO, registrantDAO, CreateRegistrantData } from '../dao';
import { 
  RegistrantDto, 
  RegistrantDetailDto, 
  SelectedEventDto,
  ClubAffiliationDto,
  RegistrationRequestDto,
  RegistrationResponseDto,
  EventDto,
} from '../dto';
import { EmailList } from '../../../models/EmailList';
import { memberProfileService } from '../../../services/memberProfileService';
import { calculateAge, MINIMUM_MEMBER_AGE } from '@cufc/shared';
import {
  M2EventPostResult,
  tournamentRegistrationNotificationService,
} from './TournamentRegistrationNotificationService';

export class RegistrationError extends Error {
  constructor(message: string, public statusCode: number = 400) {
    super(message);
    this.name = 'RegistrationError';
  }
}

export interface SubmitRegistrationData {
  m2TournamentId: number;
  tournamentName: string;
  selectedEvents: SelectedEventDto[];
  preferredFirstName: string;
  preferredLastName: string;
  legalFirstName: string;
  legalLastName: string;
  email: string;
  phoneNumber?: string;
  clubAffiliation?: ClubAffiliationDto;
  baseFeeChargedInCents: number;
  userId?: string;
  auth0Id?: string;
  isRequestedAlternativeQualification?: boolean;
}

export class RegistrationService {
  
  async processRegistration(
    m2TournamentId: number,
    request: RegistrationRequestDto,
    auth0Id?: string,
    auth0Email?: string
  ): Promise<RegistrationResponseDto> {
    const tournament = await tournamentService.getTournamentDetails(m2TournamentId);
    if (!tournament) {
      throw new RegistrationError('Tournament not found', 404);
    }

    console.log(
      `[RegistrationService] Registration request received for tournament ${m2TournamentId}: ${request.selectedEvents.length} event(s) selected`
    );

    // Validate that selected events are open for registration
    this.validateEventRegistrationStatus(tournament.events, request.selectedEvents);

    // Minors are not permitted to register for or attend events
    this.validateMinimumAge(request.dateOfBirth);

    let userId: string | undefined;
    let hasExistingRegistration = false;
    if (auth0Id) {
      const profile = await memberProfileService.getByAuth0Id(auth0Id);
      userId = profile?._id;
      hasExistingRegistration = await this.hasExistingPaidRegistration(auth0Id, m2TournamentId, auth0Email);
    }

    const baseFeeToCharge = hasExistingRegistration ? 0 : tournament.basePriceInCents;

    const submitData: SubmitRegistrationData = {
      m2TournamentId,
      tournamentName: tournament.name,
      selectedEvents: request.selectedEvents,
      preferredFirstName: request.preferredFirstName,
      preferredLastName: request.preferredLastName,
      legalFirstName: request.legalFirstName,
      legalLastName: request.legalLastName,
      email: request.email,
      phoneNumber: request.phoneNumber,
      clubAffiliation: request.clubAffiliation,
      baseFeeChargedInCents: baseFeeToCharge,
      userId,
      auth0Id,
      isRequestedAlternativeQualification: request.isRequestedAlternativeQualification,
    };

    const { registrant, paymentId } = await this.createRegistrant(submitData);

    console.log(
      `[RegistrationService] Created registrant ${registrant.id} (payment ${paymentId}) for tournament ${m2TournamentId}` +
      ` - base fee charged: ${baseFeeToCharge} cents, existing-registration exemption: ${hasExistingRegistration}`
    );

    const { paymentUrl } = await tournamentSquareService.createOrderWithPaymentLink({
      tournamentName: tournament.name,
      selectedEvents: request.selectedEvents,
      baseFeeInCents: baseFeeToCharge,
      paymentId,
      m2TournamentId,
      registrantId: registrant.id,
    });

    console.log(`[RegistrationService] Square checkout created for registrant ${registrant.id} (payment ${paymentId})`);

    return {
      registrantId: registrant.id,
      paymentId,
      paymentUrl,
    };
  }

  private async createRegistrant(data: SubmitRegistrationData): Promise<{ registrant: RegistrantDetailDto; paymentId: string }> {
    const tournament = await tournamentDAO.findOrCreate(data.m2TournamentId, data.tournamentName);
    const paymentId = this.generatePaymentId(data.m2TournamentId);

    const createData: CreateRegistrantData = {
      ...data,
      tournamentId: tournament.id,
      paymentId,
    };

    const registrant = await registrantDAO.create(createData);
    return { registrant, paymentId };
  }

  /**
   * @deprecated Use processRegistration instead
   */
  async submitRegistration(data: SubmitRegistrationData): Promise<{ registrant: RegistrantDetailDto; paymentId: string }> {
    return this.createRegistrant(data);
  }

  async hasExistingPaidRegistration(auth0Id: string, m2TournamentId: number, email?: string): Promise<boolean> {
    const profile = await memberProfileService.getByAuth0Id(auth0Id);
    if (profile?._id) {
      const byUserId = await registrantDAO.findPaidByUserIdAndTournament(profile._id.toString(), m2TournamentId);
      if (byUserId) {
        return true;
      }
    }

    const byAuth0 = await registrantDAO.findPaidByAuth0AndTournament(auth0Id, m2TournamentId);
    if (byAuth0) {
      return true;
    }

    if (email) {
      const byEmail = await registrantDAO.findPaidByEmailAndTournament(email, m2TournamentId);
      if (byEmail) {
        return true;
      }
    }

    return false;
  }

  async getRegistrantsByUser(auth0Id: string): Promise<RegistrantDto[]> {
    return registrantDAO.findByAuth0Id(auth0Id);
  }

  async finalizePayment(
    paymentId: string,
    squareOrderId: string,
    amountPaidInCents: number
  ): Promise<RegistrantDetailDto | null> {
    // Atomic update - only succeeds if not already paid (idempotent for duplicate webhooks)
    const registrant = await registrantDAO.markPaidIfNotAlready(paymentId, {
      squareOrderId,
      amountPaidInCents,
    });

    if (!registrant) {
      console.log(`[RegistrationService] Payment ${paymentId} already processed or not found, skipping`);
      return null;
    }

    console.log(
      `[RegistrationService] Payment finalized for registrant ${registrant.id} (payment ${paymentId}), ` +
      `tournament ${registrant.m2TournamentId}, amount ${amountPaidInCents} cents, square order ${squareOrderId}`
    );

    await this.postToM2(registrant);
    await this.addToTournamentEmailList(registrant);
    await tournamentRegistrationNotificationService.sendRegistrationAlert(registrant);

    return registrant;
  }

  private async postToM2(registrant: RegistrantDetailDto): Promise<void> {
    let m2Service: IM2Service | undefined;
    let serviceInitializationFailed = false;
    let serviceInitializationError: unknown;
    try {
      m2Service = getM2Service();
    } catch (error) {
      serviceInitializationFailed = true;
      serviceInitializationError = error;
    }

    const eventResults: M2EventPostResult[] = [];
    for (const event of registrant.selectedEvents) {
      if (serviceInitializationFailed || !m2Service) {
        eventResults.push({
          eventId: event.m2EventId,
          eventName: event.eventName,
          succeeded: false,
          error: serviceInitializationFailed
            ? serviceInitializationError
            : new Error('M2 service could not be initialized'),
        });
        continue;
      }

      const personData: M2AddPersonData = {
        email: registrant.email,
        displayName: `${registrant.preferredFirstName} ${registrant.preferredLastName}`,
        firstName: registrant.legalFirstName,
        lastName: registrant.legalLastName,
        clubId: registrant.clubAffiliation?.m2ClubId,
      };

      try {
        await m2Service.addPersonToEvent(event.m2EventId, personData, {
          registrantId: registrant.id,
          eventName: event.eventName,
        });
        eventResults.push({ eventId: event.m2EventId, eventName: event.eventName, succeeded: true });
      } catch (error) {
        eventResults.push({
          eventId: event.m2EventId,
          eventName: event.eventName,
          succeeded: false,
          error,
          ...(error instanceof M2RequestError ? { diagnostics: error.diagnostics } : {}),
        });
      }
    }

    const allEventsSucceeded = eventResults.every(result => result.succeeded);
    const succeededCount = eventResults.filter(result => result.succeeded).length;
    console.log(
      `[RegistrationService] M2 posting complete for registrant ${registrant.id}: ${succeededCount}/${eventResults.length} event(s) succeeded`
    );

    try {
      await registrantDAO.updateM2StatusByPaymentId(registrant.paymentId, allEventsSucceeded);
    } catch (statusError) {
      console.error(`[RegistrationService] Failed to record M2 registration status for registrant ${registrant.id}:`, statusError);
    }

    if (!allEventsSucceeded) {
      await tournamentRegistrationNotificationService.sendM2RegistrationReport(
        registrant,
        eventResults
      );
    }
  }

  private async addToTournamentEmailList(registrant: RegistrantDetailDto): Promise<void> {
    const listId = `tournament-${registrant.m2TournamentId}`;
    const listName = `${registrant.tournamentName} Registrants`;

    try {
      let list = await EmailList.findOne({ id: listId });
      if (!list) {
        list = new EmailList({ id: listId, name: listName, emails: [] });
      }
      if (!list.emails.includes(registrant.email.toLowerCase())) {
        list.emails.push(registrant.email.toLowerCase());
        await list.save();
      }
    } catch (error) {
      console.error(`[RegistrationService] Failed to add registrant ${registrant.id} to tournament email list:`, error);
    }
  }

  private validateMinimumAge(dateOfBirth: string): void {
    if (!dateOfBirth?.trim()) {
      throw new RegistrationError('Date of birth is required', 400);
    }

    const dob = new Date(dateOfBirth);
    if (Number.isNaN(dob.getTime())) {
      throw new RegistrationError('Invalid date of birth', 400);
    }

    if (calculateAge(dob) < MINIMUM_MEMBER_AGE) {
      throw new RegistrationError(`Participants must be at least ${MINIMUM_MEMBER_AGE} years old to register.`, 400);
    }
  }

  private validateEventRegistrationStatus(events: EventDto[], selectedEvents: SelectedEventDto[]): void {
    const eventMap = new Map(events.map(e => [e.m2EventId, e]));

    for (const selected of selectedEvents) {
      const event = eventMap.get(selected.m2EventId);
      if (!event) {
        throw new RegistrationError(`Event ${selected.eventName} not found in tournament`, 400);
      }

      if (event.registrationStatus === 'waitlist') {
        throw new RegistrationError(
          `Registration for "${event.eventName}" is waitlisted. Please contact the club to join the waitlist.`,
          400
        );
      }

      if (event.registrationStatus === 'closed') {
        throw new RegistrationError(
          `Registration for "${event.eventName}" is closed.`,
          400
        );
      }
    }
  }

  private generatePaymentId(m2TournamentId: number): string {
    const timestamp = Date.now();
    const random = Math.floor(Math.random() * 1000000).toString().padStart(6, '0');
    return `${m2TournamentId}-${timestamp}-${random}`;
  }

}

export const registrationService = new RegistrationService();
