export function realmLabel(fullName: string): string {
  const names = fullName.split(" / ");
  return names.length > 1 ? `${names[0]} (+${names.length - 1})` : fullName;
}

const searchable = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’\s-]/g, "");

/** Whether any of a market's realm names contains the query, whatever the accents, spaces and capitals. */
export const matchesRealm = (fullName: string, query: string) => searchable(fullName).includes(searchable(query));
