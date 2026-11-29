import type { EventDto, SelectedEventDto } from '@cufc/shared';
import { Link } from 'react-router-dom';
import { formatEventDateHeader, formatEventTime } from '../../../utils/dateUtils';

interface EventSelectionProps {
  readonly events: EventDto[];
  readonly selectedEvents: SelectedEventDto[];
  readonly onSelectionChange: (events: SelectedEventDto[]) => void;
  readonly basePriceInCents: number;
  readonly skipBaseFee?: boolean;
}

function formatPrice(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function groupEventsByDate(events: EventDto[]): Map<string, EventDto[]> {
  const grouped = new Map<string, EventDto[]>();
  for (const event of events) {
    const list = grouped.get(event.date) ?? [];
    list.push(event);
    grouped.set(event.date, list);
  }
  return grouped;
}

export function EventSelection({ events, selectedEvents, onSelectionChange, basePriceInCents, skipBaseFee = false }: EventSelectionProps) {
  const selectedIds = new Set(selectedEvents.map(e => e.m2EventId));

  const handleToggle = (event: EventDto) => {
    const isFull = !event.isWaitlistOnly && Boolean(
      event.participantsCap && event.participantsCount >= event.participantsCap
    );
    const isUnavailable = Boolean(isFull || event.isWaitlistOnly);

    if (isUnavailable && !selectedIds.has(event.m2EventId)) {
      return;
    }

    if (selectedIds.has(event.m2EventId)) {
      onSelectionChange(selectedEvents.filter(e => e.m2EventId !== event.m2EventId));
    } else {
      onSelectionChange([
        ...selectedEvents,
        {
          m2EventId: event.m2EventId,
          eventName: event.eventName,
          priceInCents: event.priceInCents,
        },
      ]);
    }
  };

  const eventsTotal = selectedEvents.reduce((sum, e) => sum + e.priceInCents, 0);
  const effectiveBaseFee = skipBaseFee ? 0 : basePriceInCents;
  const totalPrice = eventsTotal + effectiveBaseFee;

  if (!events || events.length === 0) {
    return (
      <div className="text-gray-500 text-center py-4">
        No events available for registration.
      </div>
    );
  }

  const grouped = groupEventsByDate(events);
  const sortedDates = Array.from(grouped.keys()).sort((a, b) => a.localeCompare(b));

  return (
    <div>
      <div className="space-y-6">
        {sortedDates.map(date => (
          <div key={date}>
            <div className="text-sm font-semibold text-navy uppercase tracking-wider border-b border-gray-200 pb-2 mb-3">
              {formatEventDateHeader(date)}
            </div>
            <div className="space-y-3">
              {grouped.get(date)?.map(event => {
                const isSelected = selectedIds.has(event.m2EventId);
                const time = formatEventTime(event.startTime);
                const isFull = !event.isWaitlistOnly && Boolean(
                  event.participantsCap && event.participantsCount >= event.participantsCap
                );
                const isWaitlistOnly = !!event.isWaitlistOnly;
                const isUnavailable = isFull || isWaitlistOnly;
                return (
                  <label
                    key={event.m2EventId}
                    className={`flex items-start gap-4 p-4 border rounded-lg transition-colors ${
                      isUnavailable && !isSelected
                        ? 'border-gray-200 bg-gray-50 opacity-60 cursor-not-allowed'
                        : isSelected
                          ? 'border-navy bg-light-navy cursor-pointer'
                          : 'border-gray-200 hover:border-gray-300 cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => handleToggle(event)}
                      disabled={isUnavailable && !isSelected}
                      className="mt-1 h-5 w-5 text-navy rounded border-gray-300 focus:ring-navy disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                    <div className="flex-grow min-w-0">
                      <div className="font-medium text-gray-800">{event.eventName}</div>
                      <div className="text-sm text-gray-500 mt-1">
                        {event.weapon}
                        {time && ` • ${time}`}
                      </div>
                      <div className={`text-sm mt-1 ${isUnavailable ? 'text-red-600 font-medium' : 'text-gray-400'}`}>
                        {event.participantsCount} registered
                        {event.participantsCap && ` / ${event.participantsCap} max`}
                        {isUnavailable && ' - WAITLISTED'}
                      </div>
                      {isUnavailable && (
                        <p className="text-sm text-gray-600 mt-2">
                          This event is waitlisted. To be added to the waitlist, please use the{' '}
                          <Link to="/contact" className="text-navy underline hover:text-blue-800">
                            contact page
                          </Link>.
                        </p>
                      )}
                    </div>
                    <div className="text-navy font-semibold whitespace-nowrap">
                      {formatPrice(event.priceInCents)}
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {selectedEvents.length >= 1 && (
        <div className="mt-6 pt-4 border-t border-gray-200">
          <div className="space-y-2 text-sm text-gray-600">
            {skipBaseFee ? (
              <div className="flex justify-between text-green-600">
                <span>Registration Fee (already paid)</span>
                <span>{formatPrice(0)}</span>
              </div>
            ) : effectiveBaseFee > 0 && (
              <div className="flex justify-between">
                <span>Registration Fee</span>
                <span>{formatPrice(effectiveBaseFee)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>{selectedEvents.length} event{selectedEvents.length === 1 ? '' : 's'}</span>
              <span>{formatPrice(eventsTotal)}</span>
            </div>
          </div>
          <div className="flex justify-between items-center mt-3 pt-3 border-t border-gray-100">
            <span className="font-semibold text-gray-800">Total</span>
            <span className="text-xl font-bold text-navy">
              {formatPrice(totalPrice)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
