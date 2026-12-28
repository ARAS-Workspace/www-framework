import React from 'react';
import { useLang } from '@shared/i18n';
import { useMeasurement } from './useMeasurement';
import en from './lang.en.json';
import tr from './lang.tr.json';
import './Measurement.scss';

// The text of the module: one file for each language, read through useLang.
const lang = { en, tr };

/**
 * The way back to the question, for the foot of a page: a button in the dress
 * the layout gives its links. It is drawn for every visitor, also for one who
 * was never asked, and answers with the question. A site that measures no
 * visits has none.
 */
export const MeasurementChoice: React.FC<{ className?: string }> = ({ className }) => {
  const measurement = useMeasurement();
  const t = useLang(lang);
  if (!measurement) return null;

  return (
    <button
      type="button"
      className={['measurement-choice', className].filter(Boolean).join(' ')}
      // The button itself is handed over: Safari gives a button that is clicked no focus.
      onClick={(event) => measurement.askAgain(event.currentTarget)}
    >
      {t.choice}
    </button>
  );
};
