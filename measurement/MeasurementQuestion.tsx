import React, { useEffect, useRef } from 'react';
import { Button } from '@carbon/react';
import { CheckmarkFilled, CloseFilled } from '@carbon/icons-react';
import { useLang } from '@shared/i18n';
import { useLinkNavigation, useSiteHref } from '@shared/lib/useLinkNavigation';
import type { Answer } from './visit';
import en from './lang.en.json';
import tr from './lang.tr.json';
import './Measurement.scss';

// The text of the module: one file for each language, read through useLang.
const lang = { en, tr };

interface MeasurementQuestionProps {
  /** The route of the page that says what is measured. */
  notice: string;
  /** Whether visits are measured now, for a visitor who opened the question again. Null for one who is asked for the first time. */
  state: { measured: boolean } | null;
  onAnswer: (answer: Answer) => void;
}

/**
 * The question itself, at the foot of the window and after the last part of
 * the page. The page stays in use while it stands there: it takes no focus of its own, and
 * nothing waits for the answer but the measurement. The two answers are drawn
 * alike, yes in green and no in red, so neither is put forward. A visitor who
 * opened it again is taken to it, and is told how things stand beside its
 * title, in the colour of the answer it goes with.
 */
export const MeasurementQuestion: React.FC<MeasurementQuestionProps> = ({ notice, state, onAnswer }) => {
  const t = useLang(lang);
  const go = useLinkNavigation();
  const drawn = useSiteHref();
  const self = useRef<HTMLElement>(null);
  const opened = state !== null;

  useEffect(() => {
    if (opened) self.current?.focus({ preventScroll: true });
  }, [opened]);

  return (
    <section ref={self} className="measurement-question" aria-label={t.title} tabIndex={-1}>
      <div className="measurement-question__text">
        <div className="measurement-question__head">
          <p className="measurement-question__title">{t.title}</p>
          {state && (
            <p className={`measurement-question__state measurement-question__${state.measured ? 'yes' : 'no'}`}>
              {state.measured ? <CheckmarkFilled aria-hidden /> : <CloseFilled aria-hidden />}
              {state.measured ? t.on : t.off}
            </p>
          )}
        </div>
        <p className="measurement-question__body">
          {state === null ? t.asked : t.again}{' '}
          <a href={drawn(notice)} onClick={(event) => go(event, notice)}>
            {t.details}
          </a>
        </p>
      </div>
      <div className="measurement-question__answers">
        <Button kind="tertiary" size="md" className="measurement-question__no" onClick={() => onAnswer('no')}>
          {t.no}
        </Button>
        <Button kind="tertiary" size="md" className="measurement-question__yes" onClick={() => onAnswer('yes')}>
          {t.yes}
        </Button>
      </div>
    </section>
  );
};
