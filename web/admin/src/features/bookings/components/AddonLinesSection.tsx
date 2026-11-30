import { useEffect, useId, useRef, useState } from 'react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Button } from '@shared/components/Button/Button';
import { Field, inputClass } from '@shared/components/Field/Field';
import { formatMoney } from '@shared/utils/money';
import { api, keys } from '@/lib/api';
import type { Addon } from '@/lib/types';
import { isMiscellaneous, lineAmount, MISCELLANEOUS_NAME_PLACEHOLDER, settingsPrice } from '../utils/bookingForm';
import type { BookingFormValues } from './BookingDialog';
import styles from './BookingDialog.module.css';

const numberOrNull = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v));

/**
 * Hire price and the booking's add-on lines. Adding, editing and removing lines only changes the form: nothing is saved
 * until the booking is.
 *
 * On a new booking the prices follow its choices (decision 46): the hire price follows the boat, period type and start date,
 * and each line's unit price follows the period type, until staff type in that field. A saved booking is never re-priced.
 */
export function AddonLinesSection({ addons, bookingId, isNew, ids, errorHirePrice }: {
  addons: Addon[];
  bookingId: string | null;
  isNew: boolean;
  ids: { hirePrice: string };
  errorHirePrice?: string;
}) {
  const { control, register, getValues, setValue, formState: { errors } } = useFormContext<BookingFormValues>();
  const { fields, append, remove } = useFieldArray({ control, name: 'addonLines', keyName: 'key' });
  const lines = useWatch({ control, name: 'addonLines' }) ?? [];
  const [boatId, startDate, endDate, periodType] = useWatch({ control, name: ['boatId', 'startDate', 'endDate', 'periodType'] });
  // Active add-ons in the admin-defined order, Miscellaneous last, whatever the boat (§12.1).
  const active = addons.filter((a) => a.isActive);
  const [picked, setPicked] = useState(active[0]?.id ?? '');
  const pickerId = useId();

  // Fields staff have typed in stop following (decision 46): the hire price, and lines by their field-array key.
  const hireTyped = useRef(false);
  const typedLines = useRef(new Set<string>());

  const quote = useQuery({
    queryKey: ['prefill', boatId, periodType, startDate],
    queryFn: () => api.quote({ boatId, periodType, startDate, addonIds: [] }),
    enabled: isNew && !!boatId && !!startDate && periodType !== 'Custom',
  });
  // The hire price follows the quote: emptied when there is no price (no boat, a Custom booking, a boat without that rate).
  useEffect(() => {
    if (!isNew || hireTyped.current) return;
    const noPrice = !boatId || !startDate || periodType === 'Custom';
    const price = noPrice ? null : quote.data?.hirePrice;
    if (price !== undefined && getValues('hirePrice') !== price) setValue('hirePrice', price, { shouldDirty: true });
  }, [isNew, boatId, startDate, periodType, quote.data]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each line's unit price follows the period type, from the Settings prices.
  useEffect(() => {
    if (!isNew) return;
    fields.forEach((f, i) => {
      if (typedLines.current.has(f.key)) return;
      const price = settingsPrice(addons.find((a) => a.id === f.addonId), periodType);
      if (getValues(`addonLines.${i}.unitPrice`) !== price) setValue(`addonLines.${i}.unitPrice`, price, { shouldDirty: true });
    });
  }, [isNew, periodType]); // eslint-disable-line react-hooks/exhaustive-deps

  // Remaining capacity for the dates (excluding this booking), for the picked add-on and every capacity-limited line.
  const capacityIds = Array.from(new Set([picked, ...lines.map((l) => l.addonId)])).filter((id) => addons.find((a) => a.id === id)?.capacity != null);
  const datesValid = !!startDate && !!endDate && endDate > startDate;
  const remaining = useQueries({
    queries: capacityIds.map((id) => ({
      queryKey: keys.addonRemaining(id, startDate, endDate, bookingId),
      queryFn: () => api.addonRemaining(id, startDate, endDate, bookingId ?? undefined),
      enabled: datesValid,
      staleTime: 30_000,
    })),
  });
  const remainingFor = (id: string) => remaining[capacityIds.indexOf(id)]?.data?.remaining;

  const add = () => {
    const addon = addons.find((a) => a.id === picked);
    if (!addon) return;
    // A Miscellaneous line starts with an empty name for staff to type (decision 45).
    append({ id: null, addonId: addon.id, name: isMiscellaneous(addon.id) ? '' : addon.name, quantity: 1, unitPrice: settingsPrice(addon, getValues('periodType')) });
  };

  return (
    <div className={styles.addons}>
      <div className={styles.hireRow}>
        <Field label="Hire price" htmlFor={ids.hirePrice} error={errorHirePrice}
          hint={periodType === 'Custom' ? 'Custom stays: type the price.' : isNew ? 'Pre-filled from the rate table.' : undefined}>
          <input id={ids.hirePrice} type="number" min={0} step="0.01" className={inputClass}
            {...register('hirePrice', { setValueAs: numberOrNull, onChange: () => { hireTyped.current = true; } })} />
        </Field>
      </div>

      <h3 className={styles.subheading}>Add-ons</h3>
      {fields.length === 0 && <p className={styles.muted}>No add-ons.</p>}
      <ul className={styles.lines}>
        {fields.map((f, i) => {
          const line = lines[i] ?? f;
          const amount = lineAmount(line);
          const left = remainingFor(line.addonId);
          const totalQty = lines.filter((l) => l.addonId === line.addonId).reduce((s, l) => s + (Number(l.quantity) || 0), 0);
          const unit = addons.find((a) => a.id === line.addonId)?.capacityUnitLabel;
          const misc = isMiscellaneous(line.addonId);
          return (
            <li key={f.key} className={styles.line} data-testid={`line-${i}`}>
              {misc ? (
                <Field label="Name" htmlFor={`${pickerId}-n-${i}`} error={errors.addonLines?.[i]?.name?.message}>
                  <input id={`${pickerId}-n-${i}`} className={inputClass} placeholder={MISCELLANEOUS_NAME_PLACEHOLDER}
                    {...register(`addonLines.${i}.name`)} />
                </Field>
              ) : <div className={styles.lineName}>{line.name}</div>}
              <Field label="Quantity" htmlFor={`${pickerId}-q-${i}`} error={errors.addonLines?.[i]?.quantity?.message}>
                <input id={`${pickerId}-q-${i}`} type="number" min={1} className={inputClass} {...register(`addonLines.${i}.quantity`, { setValueAs: numberOrNull })} />
              </Field>
              <Field label="Unit price" htmlFor={`${pickerId}-p-${i}`} error={errors.addonLines?.[i]?.unitPrice?.message}>
                <input id={`${pickerId}-p-${i}`} type="number" min={0} step="0.01" className={inputClass} placeholder="Price TBC"
                  {...register(`addonLines.${i}.unitPrice`, { setValueAs: numberOrNull, onChange: () => { typedLines.current.add(f.key); } })} />
              </Field>
              <div className={styles.lineTotal}>
                <span className={styles.totalLabel}>Total</span>
                <span data-testid={`line-total-${i}`}>{amount === null ? 'Price TBC' : formatMoney(amount)}</span>
              </div>
              <Button variant="danger" size="sm" onClick={() => remove(i)} aria-label={`Remove ${misc ? line.name || 'Miscellaneous' : line.name}`}>Remove</Button>
              {left !== undefined && (
                <div className={styles.capacity}>
                  {left} {unit ?? 'available'} remaining for these dates
                  {totalQty > left && <strong className={styles.warn}> — exceeds capacity</strong>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className={styles.picker}>
        <label htmlFor={pickerId} className="visually-hidden">Add-on to add</label>
        <select id={pickerId} className={inputClass} value={picked} onChange={(e) => setPicked(e.target.value)}>
          {active.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <Button onClick={add} disabled={!picked}>Add</Button>
        {remainingFor(picked) !== undefined && <span className={styles.muted}>{remainingFor(picked)} remaining for these dates</span>}
      </div>
    </div>
  );
}
