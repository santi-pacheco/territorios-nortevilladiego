/**
 * Gestión ▸ Carrito: the editor screen for the territory-cart roster.
 *
 * Four sub-tabs share one data load: the public cart board (`cart_places`, `cart_slots`,
 * `cart_schedules`, `cart_assignments`, `cart_blackouts`) and the editor-only people roster.
 */
import { useState, type ReactNode } from 'react';
import {
  carritoPeople,
  mutations,
  useCartSchedule,
  useDataMutation,
  usePeople,
  type CartScheduleRow,
} from '@territorios/data';
import { GenerarTab } from './GenerarTab';
import { LugaresTab } from './LugaresTab';
import { PersonasTab } from './PersonasTab';
import { TurnosTab } from './TurnosTab';
import {
  ConflictBar,
  DeleteButton,
  EmptyState,
  SubTabs,
  TabSkeleton,
  errorMessage,
  useWriteState,
  type TabSpec,
} from './ui';

type Tab = 'personas' | 'lugares' | 'turnos' | 'generar';

const TABS: readonly TabSpec<Tab>[] = [
  { value: 'personas', label: 'Personas' },
  { value: 'lugares', label: 'Lugares' },
  { value: 'turnos', label: 'Turnos' },
  { value: 'generar', label: 'Generar' },
];

type BoardQuery = ReturnType<typeof useCartSchedule>;
type RosterQuery = ReturnType<typeof usePeople>;

export function GestionCarrito() {
  const [tab, setTab] = useState<Tab>('personas');
  const [scheduleId, setScheduleId] = useState<string | undefined>(undefined);
  const board = useCartSchedule(scheduleId);
  const schedules = [...(board.data?.schedules ?? [])].sort((a, b) =>
    b.start_date.localeCompare(a.start_date),
  );
  const roster = usePeople();

  return (
    <div className="flex flex-col gap-4">
      {/* The Gestión layout owns the page h1; this is the section heading. */}
      <h2 className="text-title font-bold">Carrito</h2>

      <SubTabs value={tab} onChange={setTab} tabs={TABS} />

      {tab === 'generar' && schedules.length > 0 && (
        <SchedulePicker
          schedules={schedules}
          selected={board.data?.schedule ?? null}
          onSelect={setScheduleId}
          // The deleted id no longer resolves: fall back to the current schedule.
          onDeleted={() => setScheduleId(undefined)}
        />
      )}

      <CarritoBody tab={tab} board={board} roster={roster} />
    </div>
  );
}

/**
 * Choose which published schedule Generar edits, and delete one that is no longer wanted.
 * Deleting removes its assignments too (`on delete cascade`); blackouts are per date, not per
 * schedule, so they stay.
 */
function SchedulePicker({
  schedules,
  selected,
  onSelect,
  onDeleted,
}: {
  schedules: CartScheduleRow[];
  selected: CartScheduleRow | null;
  onSelect: (id: string) => void;
  onDeleted: () => void;
}) {
  const deleteSchedule = useDataMutation(mutations.deleteSchedule);
  const write = useWriteState();

  async function remove(row: CartScheduleRow, version = row.version) {
    write.setError(null);
    try {
      await deleteSchedule.mutateAsync({ id: row.id, version });
      onDeleted();
    } catch (error) {
      if (!write.report(error, 'El cronograma', (v) => void remove(row, v))) {
        write.setError(errorMessage(error));
      }
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1">
          <span className="text-secondary text-ink-soft">Cronograma</span>
          <select
            className="field"
            value={selected?.id ?? ''}
            onChange={(e) => onSelect(e.target.value)}
          >
            {!selected && <option value="">Elegí un cronograma</option>}
            {schedules.map((s) => (
              <option key={s.id} value={s.id}>
                {scheduleLabel(s, schedules)}
              </option>
            ))}
          </select>
        </label>
        {selected && (
          <DeleteButton
            key={selected.id}
            label="Eliminar cronograma"
            busy={deleteSchedule.isPending}
            onConfirm={() => void remove(selected)}
          />
        )}
      </div>
      <ConflictBar write={write} />
    </div>
  );
}

/**
 * "Name (01/12 – 31/12/2026)". When another schedule has the same name and dates, the last
 * save time is appended so look-alike copies can still be told apart.
 */
function scheduleLabel(s: CartScheduleRow, all: CartScheduleRow[]): string {
  const base = `${s.name} (${formatRange(s.start_date, s.end_date)})`;
  const twin = all.some(
    (o) =>
      o.id !== s.id &&
      o.name === s.name &&
      o.start_date === s.start_date &&
      o.end_date === s.end_date,
  );
  if (!twin) return base;
  const saved = new Date(s.updated_at).toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${base} · guardado ${saved}`;
}

/** "2026-12-01".."2026-12-31" → "01/12 – 31/12/2026". */
function formatRange(start: string, end: string): string {
  const [sy, sm, sd] = start.split('-');
  const [ey, em, ed] = end.split('-');
  const from = sy === ey ? `${sd}/${sm}` : `${sd}/${sm}/${sy}`;
  return `${from} – ${ed}/${em}/${ey}`;
}

function CarritoBody({ tab, board, roster }: { tab: Tab; board: BoardQuery; roster: RosterQuery }) {
  if (board.isPending) return <TabSkeleton />;

  if (board.isError && !board.data) {
    return (
      <EmptyState
        title="No pudimos cargar el carrito"
        body="Revisá la conexión. Cuando vuelva, se actualiza solo."
      >
        <button type="button" className="btn-secondary" onClick={() => void board.refetch()}>
          Reintentar
        </button>
      </EmptyState>
    );
  }

  const data = board.data;
  if (!data) return <TabSkeleton />;

  if (tab === 'lugares') return <LugaresTab places={data.places} />;
  if (tab === 'turnos') return <TurnosTab slots={data.slots} places={data.places} />;

  return (
    <RosterGate roster={roster}>
      {(people) =>
        tab === 'personas' ? (
          <PersonasTab roster={people} slots={data.slots} places={data.places} />
        ) : (
          <GenerarTab
            key={data.schedule?.id ?? 'nuevo'}
            roster={carritoPeople(people)}
            board={data}
          />
        )
      }
    </RosterGate>
  );
}

/** Personas and Generar need the editor-only roster; show a skeleton while it loads. */
function RosterGate({
  roster,
  children,
}: {
  roster: RosterQuery;
  children: (roster: NonNullable<RosterQuery['data']>) => ReactNode;
}) {
  if (roster.isPending) return <TabSkeleton />;
  if (roster.isError && !roster.data) {
    return (
      <EmptyState
        title="No pudimos cargar las personas"
        body="Solo los encargados ven esta lista. Entrá con tu cuenta de encargado y reintentá."
      >
        <button type="button" className="btn-secondary" onClick={() => void roster.refetch()}>
          Reintentar
        </button>
      </EmptyState>
    );
  }
  if (!roster.data) return <TabSkeleton />;
  return <>{children(roster.data)}</>;
}

export default GestionCarrito;
export const Component = GestionCarrito;
