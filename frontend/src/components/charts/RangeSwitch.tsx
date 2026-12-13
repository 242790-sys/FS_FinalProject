import { useId } from 'react';
import { RANGE_DAYS, RANGES } from '../../lib/analytics';
import type { AnalyticsRange } from '../../types';
import './RangeSwitch.css';

interface RangeSwitchProps {
  value: AnalyticsRange;
  onChange: (range: AnalyticsRange) => void;
}

/**
 * 7 / 30 / 90 days as a segmented control. Native radios give radiogroup semantics and arrow-key
 * movement; the selected segment is pale green and bold, and the checked state is announced.
 */
export function RangeSwitch({ value, onChange }: RangeSwitchProps) {
  const name = useId();
  return (
    <fieldset className="range-switch">
      <legend className="visually-hidden">Time range</legend>
      {RANGES.map((r) => (
        <label key={r} className="range-option">
          <input
            type="radio"
            name={name}
            value={r}
            checked={value === r}
            onChange={() => onChange(r)}
          />
          <span>{RANGE_DAYS[r]} days</span>
        </label>
      ))}
    </fieldset>
  );
}
