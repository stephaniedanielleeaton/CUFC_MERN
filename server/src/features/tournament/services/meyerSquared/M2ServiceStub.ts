import { IM2Service, M2AddPersonContext, M2AddPersonData } from './IM2Service';
import { TournamentDetailDto, ClubDto } from '../../dto';

const eventDate = new Date();
eventDate.setDate(eventDate.getDate() + 90);

const registrationCutOff = new Date(eventDate);
registrationCutOff.setDate(registrationCutOff.getDate() - 7);

const toDateString = (date: Date): string => date.toISOString().slice(0, 10);
const stubEventDate = toDateString(eventDate);
const stubRegistrationCutOff = toDateString(registrationCutOff);

export class M2ServiceStub implements IM2Service {
  private readonly stubTournaments: TournamentDetailDto[] = [
    {
      m2TournamentId: 150,
      name: `CUFC Tournament Demo ${eventDate.getFullYear()}`,
      description: '<p>Local demo tournament with open, last-seat, full waitlisted, under-capacity waitlisted, and uncapped event examples.</p>',
      startDate: stubEventDate,
      endDate: stubEventDate,
      registrationCutOff: stubRegistrationCutOff,
      basePriceInCents: 2500,
      events: [
        {
          m2EventId: 200,
          eventName: 'Single Rapier — Open',
          priceInCents: 0,
          date: stubEventDate,
          startTime: '12:00:00',
          participantsCount: 7,
          participantsCap: 24,
          weapon: 'MG Single Rapier',
          registrationStatus: 'open',
        },
        {
          m2EventId: 201,
          eventName: 'Sword and Buckler — Last Spot',
          priceInCents: 0,
          date: stubEventDate,
          startTime: '12:00:00',
          participantsCount: 23,
          participantsCap: 24,
          weapon: 'MG Sword & Buckler',
              registrationStatus: 'open',
        },
        {
          m2EventId: 202,
          eventName: 'Longsword — Waitlisted',
          priceInCents: 0,
          date: stubEventDate,
          startTime: '14:00:00',
          participantsCount: 24,
          participantsCap: 24,
          weapon: 'Longsword',
          registrationStatus: 'waitlist',
        },
        {
          m2EventId: 203,
          eventName: 'Foil — Waitlisted',
          priceInCents: 0,
          date: stubEventDate,
          startTime: '15:00:00',
          participantsCount: 8,
          participantsCap: 24,
          weapon: 'Foil',
          registrationStatus: 'waitlist',
        },
        {
          m2EventId: 204,
          eventName: 'Epee — Capacity Not Reported',
          priceInCents: 0,
          date: stubEventDate,
          startTime: '16:00:00',
          participantsCount: 8,
          weapon: 'Epee',
          registrationStatus: 'open',
        },
      ],
      address: {
        name: 'Columbus United Fencing Club',
        address1: '6475 E Main St Suite #111',
        city: 'Reynoldsburg',
        state: 'OH',
        zip: '43068',
      },
    },
  ];

  private readonly stubClubs: ClubDto[] = [
    { m2ClubId: 10, name: 'Columbus United Fencing Club' },
    { m2ClubId: 1, name: 'Test Club A' },
    { m2ClubId: 2, name: 'Test Club B' },
  ];

  public addedPersons: { eventId: number; person: M2AddPersonData }[] = [];

  async getClubTournaments(): Promise<TournamentDetailDto[]> {
    return this.stubTournaments;
  }

  async getTournament(tournamentId: number): Promise<TournamentDetailDto | null> {
    return this.stubTournaments.find(t => t.m2TournamentId === tournamentId) || null;
  }

  async getAllClubs(): Promise<ClubDto[]> {
    return this.stubClubs;
  }

  async addPersonToEvent(eventId: number, person: M2AddPersonData, context?: M2AddPersonContext): Promise<void> {
    this.addedPersons.push({ eventId, person });
    console.log(`[M2 STUB] Added person to event ${eventId}${context?.eventName ? ` (${context.eventName})` : ''}`);
  }

  clearAddedPersons(): void {
    this.addedPersons = [];
  }
}
