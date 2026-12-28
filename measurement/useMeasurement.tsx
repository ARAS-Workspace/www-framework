import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MeasurementQuestion } from './MeasurementQuestion';
import { isAsked, isMeasuring, keepAnswer, keptAnswer, measure, type Answer } from './visit';

interface MeasurementProviderProps {
  children: ReactNode;
  /** The address the site is served at. Only there is a visit measured. */
  url: string;
  /** How the site measures its visits. A site that gives nothing here measures none. */
  measurement?: { token: string; notice: string };
}

interface MeasurementContextValue {
  /** Put the question to the visitor again. The keyboard goes back to the opener once it is answered. */
  askAgain: (opener: HTMLElement) => void;
}

const MeasurementContext = createContext<MeasurementContextValue | null>(null);

/** What is known of the visitor once the page runs: whether they are asked first, and what they answered. */
interface Visitor {
  asked: boolean;
  answer: Answer | null;
}

/** A visitor who answered is taken at their word. One who has not is measured where nobody is asked first. */
const mayMeasure = ({ asked, answer }: Visitor): boolean => (answer === null ? !asked : answer === 'yes');

/**
 * The measurement of visits, for the pages it stands around.
 *
 * Nothing of it is in the document as it is served: the script is added in
 * the browser, for a visitor who may be measured, and is not asked of
 * Cloudflare for anyone else. Who is asked first is written in the document
 * (visit.ts). Such a visitor sees the question until they answer it, and
 * nothing is measured before. Any visitor can open it again
 * (MeasurementChoice) and answer another way.
 *
 * A script that runs cannot be taken back out of a document. A visitor who
 * says no while it runs has the page loaded anew, without it.
 *
 * A visit is measured at the site's own address alone. A preview and the
 * development server draw the question and keep the answer, and add nothing.
 */
const Measured: React.FC<Required<MeasurementProviderProps>> = ({ children, url, measurement }) => {
  // Read once the page runs: the served document holds no question, so the
  // first draw holds none either.
  const [visitor, setVisitor] = useState<Visitor | null>(null);
  const [again, setAgain] = useState(false);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => setVisitor({ asked: isAsked(), answer: keptAnswer() }), []);

  const measured = visitor !== null && mayMeasure(visitor);
  useEffect(() => {
    if (measured && window.location.origin === new URL(url).origin) measure(measurement.token);
  }, [measured, url, measurement.token]);

  const askAgain = useCallback((from: HTMLElement) => {
    opener.current = from;
    setAgain(true);
  }, []);

  const answered = useCallback((answer: Answer) => {
    keepAnswer(answer);
    if (answer === 'no' && isMeasuring()) {
      window.location.reload();
      return;
    }
    setVisitor((known) => known && { ...known, answer });
    setAgain(false);
    opener.current?.focus({ preventScroll: true });
    opener.current = null;
  }, []);

  const value = useMemo(() => ({ askAgain }), [askAgain]);
  const waiting = visitor !== null && visitor.asked && visitor.answer === null;

  return (
    <MeasurementContext.Provider value={value}>
      {children}
      {(waiting || again) && <MeasurementQuestion notice={measurement.notice} state={again ? { measured } : null} onAnswer={answered} />}
    </MeasurementContext.Provider>
  );
};

export const MeasurementProvider: React.FC<MeasurementProviderProps> = ({ children, url, measurement }) =>
  measurement ? (
    <Measured url={url} measurement={measurement}>
      {children}
    </Measured>
  ) : (
    <>{children}</>
  );

/** The measurement of the page's site. Null on a site that measures none. */
export const useMeasurement = (): MeasurementContextValue | null => useContext(MeasurementContext);
