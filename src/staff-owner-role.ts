/** Check role bindings only after the caller has authenticated an allowlisted staff identity. */
export function isStaffOperationalOwner(
  actor: string,
  existingOwner: string | undefined,
  additionalOwners: string | undefined,
): boolean {
  if (!/^[^\s,@]+@[^\s,@]+\.[^\s,@]+$/.test(actor)) return false;
  const matches = (value: string | undefined) => value?.trim().toLowerCase() === actor;
  return matches(existingOwner) || (additionalOwners?.split(',').some(matches) ?? false);
}
