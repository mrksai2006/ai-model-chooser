import { CORRECTION_EMAIL } from '../config';

export interface CorrectionTemplate {
  readonly address: string;
  readonly subject: string;
  readonly body: string;
  readonly href: string;
}

/** Build the exact two-line correction template used by mailto and the copyable fallback. */
export function correctionTemplate(
  modelName: string,
  address: string = CORRECTION_EMAIL,
): CorrectionTemplate {
  const subject = `Data correction: ${modelName}`;
  const body = `Model: ${modelName}\nWhat's wrong: `;
  const href = `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return { address, subject, body, href };
}
