import React, { type RefObject } from 'react';

import { LoadingSpinner } from '@shared/ui/LoadingSpinner';

import './TurnstilePlace.scss';

interface TurnstilePlaceProps {
  /** Is given the element Turnstile draws its widget in. */
  widget: RefObject<HTMLDivElement | null>;
  /** Whether the widget is there. It may have nothing to show yet. */
  drawn: boolean;
  /** Whether something went wrong: nothing is on its way then. */
  failed: boolean;
}

/**
 * The place of the security check, in the chat and in a site's own forms.
 *
 * It has the size of the widget before the widget is there, so what stands
 * around it does not move, and a spinner turns in it meanwhile. The spinner
 * stands under the widget: Turnstile does not tell when its frame has
 * something to show, and what it shows covers the spinner. A screen reader
 * hears of it until the widget is there.
 *
 * Who draws the widget says how it went. A check that failed before there was
 * a widget has no place.
 *
 * @example <TurnstilePlace widget={place} drawn={drawn} failed={failure !== null} />
 */
const TurnstilePlace: React.FC<TurnstilePlaceProps> = ({ widget, drawn, failed }) => (
  <div className="turnstile-place" hidden={failed && !drawn}>
    <div className="turnstile-place__scaled">
      {!failed && (
        <div className="turnstile-place__spinner" aria-hidden={drawn}>
          <LoadingSpinner small />
        </div>
      )}
      <div className="turnstile-place__widget" ref={widget} />
    </div>
  </div>
);

export default TurnstilePlace;
