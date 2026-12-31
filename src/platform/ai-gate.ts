/** What an AI request is refused with while Folio AI is off. */

let allowed: () => boolean = () => true;

/** Tells AI requests whether Folio AI is on; the settings store hands over
 *  its live read before anything can ask. */
export function gateAiRequests(read: () => boolean): void {
  allowed = read;
}

export function aiRequestsAllowed(): boolean {
  return allowed();
}
