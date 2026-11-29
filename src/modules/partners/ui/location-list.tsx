import { MapPin, SearchX } from "lucide-react";
import { EmptyState } from "@/shared/ui/feedback";
import type { FormState } from "@/shared/ui/form-status";
import type { LocationView } from "../application/read-models";
import { filterLocations, LOCATION_SEARCH_MIN } from "../domain/location-filter";
import { LocationCard } from "./location-card";
import { LocationSearch } from "./location-search";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** The store's addresses as a grid of cards; a search box appears once there are more than four. */
export function LocationList({ locations, save, remove, q = "" }: { locations: readonly LocationView[]; save: Action; remove: Action; q?: string }) {
  if (locations.length === 0) {
    return <EmptyState zeca icon={<MapPin />} title="Nenhum endereço ainda" reason="Cadastre ao menos um endereço para quem tem a carteirinha saber onde ir." />;
  }
  const searchable = locations.length >= LOCATION_SEARCH_MIN;
  const shown = searchable ? filterLocations(locations, q) : [...locations];
  const now = new Date();
  return (
    <div className="flex flex-col gap-4">
      {searchable ? <LocationSearch q={q} /> : null}
      <p aria-live="polite" className="text-body-md text-muted-foreground">
        {searchable && q.trim() ? `${shown.length} de ${locations.length} endereços` : `${locations.length} ${locations.length === 1 ? "endereço" : "endereços"}. O primeiro cadastrado é o principal.`}
      </p>
      {shown.length === 0 ? (
        <EmptyState icon={<SearchX />} title="Nenhum endereço encontrado" reason="Tente outro nome, rua, bairro ou cidade." />
      ) : (
        <ul aria-label="Endereços da loja" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((l) => (
            <LocationCard key={l.id} location={l} save={save} remove={remove} now={now} />
          ))}
        </ul>
      )}
    </div>
  );
}
