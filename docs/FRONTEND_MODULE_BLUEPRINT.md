# Blueprint de Módulos Frontend — Sentinel

> **Estado:** Estándar obligatorio para todo módulo nuevo o refactorizado en el portal Sentinel (`Conectividad`, `Gestión`, `Sistema` y futuros grupos).  
> **Complemento de:** [`UI_STANDARD.md`](./UI_STANDARD.md) (principios de diseño y ficha 360° de `/monitoring/:targetId`).  
> **Última actualización:** 2026-12-06.

Este documento define exactamente **qué componentes, tokens, estados de carga, controles, accesibilidad y reglas ESLint** debe cumplir cualquier módulo frontend nuevo para que todo el portal se vea y se comporte de manera idéntica.

---

## 1. Barrel único de primitivas compartidas

Todo módulo nuevo debe importar sus piezas estructurales desde el barrel canónico [`frontend/src/components/common/module/index.ts`](../frontend/src/components/common/module/index.ts). No duplicar tablas, checkboxes, paginadores ni skeletons locales.

```ts
import {
  ModuleToolbar,
  ResourceDetailDrawer,
  RowActionMenu,
  StatusPill,
  StatusShapeIcon,
  SelectionCheckbox,
  DirectoryPagination,
  ModuleListSkeleton,
  RelativeTime,
  formatExactDate,
  formatUserDateTime,
  formatUserTime,
  formatUtcDateTime,
  TABLE_ACTION_BTN,
  TABLE_CELL,
  TABLE_CHECK_CELL,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  getTableRowClass,
  type ModuleToolbarProps,
  type RowActionMenuItem,
  type StatusTone,
  type TableDensity,
  type ToolbarChipTone,
  type ToolbarStatusChip,
} from '../components/common/module';
```

Primitivas complementarias obligatorias:

| Primitiva | Ruta | Uso |
| :--- | :--- | :--- |
| `NOCPageHeader` | `src/components/common/noc/NOCPageHeader.tsx` | Encabezado de módulo + frescura en vivo + CTAs. |
| `NOCBulkActionBar` | `src/components/common/noc/NOCBulkActionBar.tsx` | Barra flotante cuando `selectedIds.length > 0`. |
| `EmptyState` | `src/components/common/EmptyState.tsx` | Estado vacío (inicial o por filtros activos). |
| `ConfirmDelete` | `src/components/common/ConfirmDelete.tsx` | Confirmación obligatoria antes de acciones destructivas. |
| `AdminButton` / `useCapability` | `src/components/common/AdminButton.tsx`, `src/hooks/useCapability.ts` | Control de acceso RBAC en acciones de escritura. |
| `useClientPagination` | `src/hooks/useClientPagination.ts` | Paginación local de 25 filas para módulos sin paginación backend. |
| `useConnectivityDirectory` | `src/hooks/useConnectivityDirectory.ts` | Directorio paginado server-side (`meta` + `items`). |
| `usePersistentDensity` / `usePersistentViewMode` | `src/hooks/usePersistentViewMode.ts` | Persistencia en `localStorage` de densidad (`compact` / `comfortable`) y vista (`table` / `grid`). |

**Prohibido usar en módulos nuevos (legado en retiro):** `NOCToolbar`, `NOCDrawer`, `NOCKpiGrid` / `NOCKpiCard` altos (~130 px), `StatusBadge` y `components/users/DirectoryPagination`.

---

## 2. Arquitectura y orden vertical de página

Toda página de listado debe usar contenedor `compact-workspace space-y-5 font-sans pb-12` (o `w-full max-w-[1400px] mx-auto` en secciones principales) respetando estrictamente esta jerarquía de arriba hacia abajo:

1. **`NOCPageHeader`** — título (`text-xl font-semibold`), descripción breve (`text-xs text-muted`), frescura en vivo (`queryKeys` / `autoRefresh`) y CTAs.
2. **Franja de KPIs compacta (opcional, máx. ~64 px)** — una sola barra horizontal con divisores verticales.
3. **Pestañas de subsección (si aplica)** — estrictamente subrayadas (`border-b-2 border-accent`).
4. **`ModuleToolbar`** — búsqueda + chips de filtro (`Todos N` + estados con conteo) + popover `Filtros` (incluye densidad y exportar CSV) + selector de vista (`table` / `grid`).
5. **`NOCBulkActionBar`** — visible únicamente al tener elementos seleccionados.
6. **Área de contenido** — exactamente una de cuatro ramas:
   - `isLoading` -> `<ModuleListSkeleton ... />`
   - `items.length === 0` -> `<EmptyState ... />`
   - `viewMode === 'table'` -> Tabla estándar
   - `viewMode === 'grid'` -> Rejilla de tarjetas estándar (`grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4`)
7. **`DirectoryPagination`** — paginador unificado (se oculta automáticamente con `<= 25` elementos).
8. **`ResourceDetailDrawer`** — panel lateral de detalle sin pérdida de contexto.
9. **Modales** — creación/edición y `<ConfirmDelete />`.

---

## 3. Encabezado (`NOCPageHeader`), frescura en vivo y botones CTA

### 3.1 Reglas del encabezado

- **No pasar `badgeText`:** la píldora redundante en mayúsculas junto al título fue retirada del estándar.
- **Recarga manual discreta:** pasar `queryKeys={['clave-modulo']}`. `NOCPageHeader` renderiza automáticamente el botón compacto `↻` (`ReloadDataButton`) cuyo tooltip informa la última consulta (`Actualizado hace X s`, hora en zona horaria del usuario + UTC) sin texto de reloj visible en el encabezado. El interruptor global **`En vivo` / `Pausado`** vive una sola vez en el `Navbar` superior (junto a la campana de alertas).
- **Jerarquía de botones CTA en `actions`:**
  - **Primario (máx. 1 por pantalla):** `inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent/90 transition-colors cursor-pointer disabled:opacity-50`
  - **Secundario:** `inline-flex items-center gap-1.5 rounded-full border border-border-input bg-surface px-3.5 py-2 text-xs font-medium text-fg hover:border-accent transition-colors cursor-pointer`
  - **Destructivo / Peligro:** `inline-flex items-center gap-1.5 rounded-full border border-down/30 bg-down/10 px-3.5 py-2 text-xs font-semibold text-down hover:bg-down/20 transition-colors cursor-pointer`
  - Evitar sombras pesadas (`shadow-md`, `shadow-lg`) y botones con esquinas cuadradas (`rounded-xl`) en el encabezado.

```tsx
<NOCPageHeader
  title="Nombre del módulo"
  description="Descripción concisa en una línea del propósito operativo."
  icon={<Shield size={22} />}
  queryKeys={['mi-modulo']}
  actions={
    <AdminButton
      capability="mi_modulo.write"
      onClick={() => setIsCreateOpen(true)}
      className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent/90 transition-colors cursor-pointer"
    >
      <Plus size={14} />
      <span>Nuevo registro</span>
    </AdminButton>
  }
/>
```

---

## 4. Franja de KPIs compacta (~64 px)

Cuando el módulo necesite métricas resumen sobre la tabla, **NO usar 4 tarjetas altas de ~130 px** (`NOCKpiGrid` / `NOCKpiCard`). Usar una única franja horizontal compacta de 3 o 4 celdas separadas por divisores verticales:

- Contenedor: `w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border`
- Cada celda (`px-4 py-3`):
  - Línea 1: etiqueta breve (`text-xs text-muted font-medium`)
  - Línea 2: valor principal (`text-lg font-semibold text-fg tabular-nums`) + dato secundario discreto si aporta contexto (`text-xs text-muted`)
- Reglas de contenido:
  - Una sola idea por celda; sin repetir iconos decorativos ni footers redundantes.
  - Si se muestra un promedio o porcentaje sobre muestras pequeñas (`n < 10`), mostrar la fracción explícita (ej. `2 de 3`) o etiqueta `estimado` en lugar de un porcentaje engañoso.

---

## 5. Barra de herramientas (`ModuleToolbar`) y chips de estado

Todo módulo de listado usa `ModuleToolbar`:

- **Chip obligatorio `Todos N`:** el primer elemento de `statusChips` siempre representa la vista completa con el total real en su etiqueta (ej. `key: 'all'`, `label: 'Todos'`, `count: totalCount`, `tone: 'neutral'`).
- **Conteos explícitos:** cada chip recibe `count` para que el operador sepa el volumen antes de filtrar (`Abiertos 3`, `Fallos 1`, `Activos 12`).
- **Estados con conteo 0:** mantener `hideWhenZero: false` (default) para chips estructurales principales para que la posición de los filtros no salte; usar `hideWhenZero: true` solo en estados excepcionales.
- **Densidad y vista:** persistidas con `usePersistentDensity('modulo_key')` y `usePersistentViewMode('modulo_key')`, conectadas a `density`/`onDensityChange` y `viewMode`/`onViewModeChange`.
- **Filtros secundarios:** van dentro de `filterContent` (popover `Filtros`), reflejando la cantidad activa en `activeFiltersCount` y limpiando todo en `onResetFilters`.

```tsx
<ModuleToolbar
  testId="mi-modulo-toolbar"
  search={search}
  onSearchChange={setSearch}
  searchPlaceholder="Buscar por nombre, correo o identificador..."
  statusFilter={statusFilter}
  onStatusFilterChange={setStatusFilter}
  statusChips={[
    { key: 'all', label: 'Todos', count: counts.total, tone: 'neutral' },
    { key: 'active', label: 'Activos', count: counts.active, tone: 'success' },
    { key: 'warning', label: 'Pendientes', count: counts.pending, tone: 'warning' },
    { key: 'error', label: 'Fallidos', count: counts.failed, tone: 'danger', pulse: counts.failed > 0 },
  ]}
  activeFiltersCount={activeFiltersCount}
  onResetFilters={handleResetFilters}
  filterContent={/* selects secundarios */}
  density={density}
  onDensityChange={setDensity}
  viewMode={viewMode}
  onViewModeChange={setViewMode}
/>
```

---

## 6. Selección múltiple (`SelectionCheckbox`)

Regla estricta en todo el portal:

- **SIEMPRE** usar `<SelectionCheckbox />` tanto en el encabezado y filas de tablas como en la esquina superior izquierda de tarjetas (`grid`).
- **NUNCA** usar `<input type="checkbox">` nativo ni iconos `<CheckSquare />` / `<Square />` de Lucide para selección.
- En tablas, envolverlo dentro de `<th className={TABLE_CHECK_CELL}>` y `<td className={TABLE_CHECK_CELL}>`.
- `SelectionCheckbox` ya incluye:
  - Objetivo clicable de `24x24 px` (`h-6 w-6`, clase `.sentinel-selection`) con caja visual de `16x16 px` (`h-4 w-4`).
  - `event.stopPropagation()` integrado para no abrir el drawer al seleccionar una fila o tarjeta.
  - Soporte opcional de `capability` para ocultarlo automáticamente a usuarios sin permiso de edición masiva.
  - Accesibilidad completa (`role="checkbox"`, `aria-checked`, `aria-label`, anillo de foco `focus-visible:ring-2 focus-visible:ring-accent`).

```tsx
<td className={TABLE_CHECK_CELL}>
  <SelectionCheckbox
    checked={selectedIds.includes(item.id)}
    label={`Seleccionar ${item.name}`}
    capability="mi_modulo.write"
    onChange={() => toggleSelect(item.id)}
  />
</td>
```

---

## 7. Tablas estándar

Toda tabla del portal debe respetar exactamente la misma geometría, tipografía, interacción y accesibilidad definida en [`tableTokens.ts`](../frontend/src/components/common/connectivity/tableTokens.ts):

### 7.1 Geometría y contenedores

- Contenedor externo: `w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl overflow-hidden shadow-sm`
- Wrapper scroll horizontal: `overflow-x-auto`
- `<table>`: `w-full text-left border-collapse`
- `<thead>`: `<tr className={`${TABLE_HEAD_ROW} border-b border-border text-muted font-medium`}>` (`h-10` = 40 px)
- Celdas de encabezado: `TABLE_CHECK_CELL` para selección, `TABLE_HEAD_CELL` para el resto.
- `<tbody>`: `divide-y divide-border/50`
- Filas `<tr>`:
  - Altura por densidad: `${getTableRowClass(density)} [&_td]:py-0` (`h-12` = 48 px en `compact`, `h-16` = 64 px en `comfortable`).
  - Borde izquierdo semántico opcional para estado/severidad: `border-l-2 border-l-down` / `border-l-warn` / `border-l-ok` / `border-l-transparent`.
  - Estado hover y seleccionado: `group transition-colors cursor-pointer hover:bg-surface-2/60` y cuando está seleccionada `bg-accent/[0.05]`.
- Columna principal (nombre/título): `${TABLE_CELL} w-full max-w-0` con texto `truncate font-medium text-fg text-sm` (y subtítulo `text-xs text-muted truncate` en `comfortable` o segunda línea compacta).
- Columnas numéricas / timestamps / IPs: `whitespace-nowrap tabular-nums` (y `font-mono text-xs` para identificadores técnicos o IPs).

### 7.2 Navegación por teclado y acciones por fila

- Toda fila clicable que abre drawer/detalle debe incluir:
  - `tabIndex={0}`
  - `onClick={() => onSelect(item)}`
  - `onKeyDown`: abrir con `Enter` o `Space` cuando el foco está sobre la fila (`if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(item); }`).
- **Acciones por fila:**
  - Columna final alineada a la derecha (`${TABLE_CELL} text-right whitespace-nowrap`).
  - Envoltorio con revelación progresiva en escritorio (siempre visible en móvil/táctil y al enfocar con teclado):
    `inline-flex items-center justify-end gap-1 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity`
  - Máximo 1–2 acciones rápidas con `TABLE_ACTION_BTN` (`h-8 w-8`) + `<RowActionMenu resourceLabel={...} items={...} />` para acciones secundarias y destructivas (`danger: true`).
  - Todas las acciones que detonen clicks sobre botones dentro de la fila deben llamar `e.stopPropagation()`.

### 7.3 Estados visuales (`StatusPill`)

- Usar `<StatusPill tone="success | warning | danger | neutral | muted" shape="check | alert | error | clock | pause | revoked | unknown" label="..." size="xs" />` (nunca `StatusBadge` ni spans ad-hoc con colores literales).
- `StatusPill` ya garantiza diferenciación por forma + color (`StatusShapeIcon`) para accesibilidad daltónica.

---

## 8. Vista de tarjetas (`grid`)

Cuando el módulo ofrece alternancia `table` / `grid`:

- Rejilla: `w-full max-w-[1400px] mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4`
- Tarjeta base: `bg-surface border rounded-2xl p-4 sm:p-5 transition-colors cursor-pointer flex flex-col justify-between gap-4 shadow-sm`
- Estado normal vs seleccionada:
  - Normal: `border-border hover:border-border-input`
  - Seleccionada: `border-accent bg-accent/[0.04] ring-1 ring-accent/40`
- Cabecera de tarjeta: `<SelectionCheckbox />` + `<StatusPill size="xs" />` a la izquierda; metadata o badge secundario a la derecha.
- Pie de tarjeta: `pt-2.5 border-t border-border/60 flex items-center justify-between` con fecha relativa (`<RelativeTime />`) a la izquierda y acciones (`TABLE_ACTION_BTN` / `RowActionMenu`) a la derecha.

---

## 9. Estados de carga: `ModuleListSkeleton` vs spinner

Regla estricta en todo el portal para eliminar spinners centrados de pantalla:

| Escenario | Qué renderizar |
| :--- | :--- |
| Carga inicial o recarga de listado en tabla | `<ModuleListSkeleton viewMode="table" density={density} count={6} columns={N} hasCheckbox={true} label="Cargando ..." />` |
| Carga inicial o recarga de listado en tarjetas | `<ModuleListSkeleton viewMode="grid" count={6} hasCheckbox={true} label="Cargando ..." />` |
| Tabla embebida dentro de una tarjeta/pestaña (ej. logs de entrega, facturas, tokens, actividad) | `<ModuleListSkeleton embedded viewMode="table" density="compact" count={4} columns={3} hasCheckbox={false} label="Cargando ..." />` |
| Carga inicial de página de configuración/perfil (formularios sin tabla) | Bloques skeleton con `bg-surface border border-border rounded-2xl animate-pulse` y barras `bg-surface-2` replicando la silueta de la página |
| Botón ejecutando mutación (`isPending`) o icono de refresco manual | `<Loader2 size={14} className="animate-spin" />` dentro del botón |

- **Prohibido:** bloques `py-20 flex items-center justify-center` con `<Loader2 size={28|32} className="animate-spin" />` como pantalla de carga de un módulo o pestaña.
- `ModuleListSkeleton` ya incluye `role="status"`, `aria-label` y `<span className="sr-only">` para lectores de pantalla.
- Ajustar `columns` al número de columnas posteriores a la columna principal (sin contar el checkbox ni la columna de acciones) para evitar saltos de layout al resolver la consulta.

---

## 10. Paginación (`DirectoryPagination`)

Todo listado debe paginarse con `DirectoryPagination` (exportado desde `components/common/module`):

- **Paginación en servidor (preferida para directorios grandes):** usar `useConnectivityDirectory` o pasar el objeto `meta` estándar (`{ page, page_size, total, total_pages }`).
- **Paginación en cliente (listas filtradas localmente):** usar el hook compartido `useClientPagination(filteredItems, 25)`:

```ts
const { pageItems, directory } = useClientPagination(filteredItems, 25);
// Renderizar pageItems en tabla/tarjetas y al final:
<DirectoryPagination directory={directory} />
```

- `DirectoryPagination` se oculta automáticamente cuando `total <= page_size` (<= 25 elementos), manteniendo limpia la pantalla en organizaciones pequeñas.

---

## 11. Drawer de detalle (`ResourceDetailDrawer`) y pestañas

Todo panel lateral de inspección/edición rápida debe usar `ResourceDetailDrawer`:

- **Panel no modal expandido por defecto:** sin fondo borroso ni bloqueo (`z-40`, `pointer-events-none` en el contenedor) para que el listado siga nítido y clicable; abre en `max-w-[700px]` por defecto con botón de contraer/expandir (`700px <-> 540px`). Al hacer clic fuera se cierra automáticamente (`useDrawerOutsideClose`), salvo si se hace clic en otra fila/tarjeta del listado (que cambia directamente al elemento seleccionado) o en un modal superior (`z-50`).
- **Cabecera compacta fija:** icono + título + `<StatusPill />` + subtítulo técnico en una sola franja limpia.
- **Pestañas estrictamente subrayadas (tanto en drawers como en páginas):**
  - Contenedor: `flex items-center gap-1 border-b border-border overflow-x-auto`
  - Botón activo: `border-0 border-b-2 border-accent text-fg font-semibold`
  - Botón inactivo: `border-0 border-b-2 border-transparent text-muted hover:text-fg font-medium`
  - **Prohibido:** pestañas tipo píldora/caja (`rounded-xl border bg-accent/15`) o botones sueltos encima de las pestañas.
- **Inputs y selects en formularios/drawers:**
  - En reposo: borde neutro `bg-surface-2 border border-border-input rounded-xl px-3.5 py-2 text-sm text-fg` (nunca borde de acento permanente en reposo).
  - En foco: `focus-visible:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/30`.
- **Pie del drawer:** acciones destructivas agrupadas en botón secundario/menú `⋯` y siempre confirmadas con `<ConfirmDelete />`.

---

## 12. Fechas, horas y zona horaria

Regla arquitectónica de todo Sentinel (backend + frontend):

1. **Almacenamiento, APIs, PostgreSQL, webhooks y CSV técnicos:** siempre en **UTC (ISO-8601)**.
2. **Presentación en UI:** siempre en la **zona horaria configurada del usuario** usando los formateadores compartidos de `components/common/module`:
   - Tiempo relativo con tooltip completo (local + UTC): `<RelativeTime value={item.updated_at} />`
   - Fecha y hora legible sin segundos (`2 dic 2026, 21:59 GMT-6`): `formatUserDateTime(value)` con `title={formatExactDate(value)}`
   - Solo hora (`21:59 GMT-6`): `formatUserTime(value)` con `title={formatExactDate(value)}`
   - Tooltip exacto (local + UTC): `formatExactDate(value)`
3. **Prohibido:** llamar directamente `new Date(x).toLocaleString(...)`, `toLocaleDateString(...)`, `toLocaleTimeString(...)` o escribir funciones `formatRelativeTime` duplicadas dentro de páginas/componentes.

---

## 13. Tokens semánticos de color, guardia ESLint, RBAC y cero emojis

### 13.1 Paleta semántica obligatoria

Nunca usar colores literales de Tailwind (`slate-*`, `gray-*`, `emerald-*`, `green-*`, `sky-*`, `blue-*`, `purple-*`, `amber-*`, `red-*`, `text-white`, `bg-black`) ni alias heredados (`bg-bg-card`, `bg-bg-dark`, `border-border-base`, `text-text-main`, `text-text-muted`, `text-text-dim`, `accent-green`, `accent-red`, `accent-yellow`, `accent-blue`, `accent-purple`) en código nuevo.

| Rol visual | Token obligatorio |
| :--- | :--- |
| Fondo principal de página | `bg-bg` |
| Superficie de tarjeta / tabla / drawer | `bg-surface` |
| Superficie secundaria / inputs / skeleton / hover | `bg-surface-2` |
| Borde estándar de contenedor / divisor | `border-border` |
| Borde de control interactivo (input, botón secundario, checkbox) | `border-border-input` |
| Texto primario | `text-fg` |
| Texto secundario / etiquetas / subtítulos | `text-muted` |
| Acento primario y texto sobre acento | `bg-accent`, `text-accent`, `text-accent-fg` |
| Estado operativo / éxito | `text-ok`, `bg-ok`, `border-ok` |
| Estado advertencia / riesgo | `text-warn`, `bg-warn`, `border-warn` |
| Estado crítico / error / destructivo | `text-down`, `bg-down`, `border-down` |
| Estado neutro / sin datos | `text-nodata`, `bg-nodata` |

### 13.2 Registro obligatorio en `frontend/eslint.config.mjs`

Al crear un nuevo módulo (página + carpeta en `src/components/<modulo>/`), **agregar sus rutas** al bloque de regla estricta de colores en [`frontend/eslint.config.mjs`](../frontend/eslint.config.mjs) para impedir cualquier regresión de colores literales en CI y desarrollo local.

### 13.3 RBAC y capacidades

- Toda acción de escritura (crear, editar, activar/desactivar, eliminar, acciones masivas) debe protegerse con `<AdminButton capability="..." />` o `useCapability(...)`.
- Las verificaciones de plan/cuotas nunca deben hardcodear mensajes desactualizados de planes en el frontend; respetar la bandera booleana y metadata devuelta por el backend (`subData.limits.*`).

### 13.4 Cero emojis y placeholders genéricos

- **Cero emojis** en código fuente, textos visibles de UI, etiquetas, tooltips, mensajes de toast, documentación y mensajes de commit. Usar exclusivamente iconos vectoriales de `lucide-react` con `size` consistente (`14`–`16` en controles, `18`–`22` en encabezados).
- **Cero empresas, marcas, dominios o IPs reales en placeholders y plantillas:** usar únicamente nombres ficticios o estándares de documentación (`Mi Empresa S.A.`, `mi-empresa`, `ejemplo.com`, `soporte@empresa.com`, rangos IP RFC-5737 `203.0.113.0/24` / `198.51.100.10`). Nunca incluir nombres de bancos, cooperativas, clientes reales ni dominios de terceros.

---

## 14. Checklist de aceptación (PR / Definición de Hecho)

Antes de dar por terminado un módulo nuevo o una homologación, verificar cada punto:

- [ ] Importa primitivas desde `src/components/common/module` (cero copias locales).
- [ ] Usa `NOCPageHeader` sin `badgeText`, con `queryKeys` (y `autoRefresh` si aplica) y CTAs `rounded-full`.
- [ ] Si tiene KPIs, usa la franja horizontal compacta (~64 px), nunca `NOCKpiCard` altos.
- [ ] Usa `ModuleToolbar` con chip `Todos N`, conteo en cada chip, densidad persistida y selector de vista persistido.
- [ ] Selección 100 % con `<SelectionCheckbox />` dentro de `TABLE_CHECK_CELL` (cero `<input type="checkbox">` ni `<CheckSquare>`).
- [ ] Tabla con `TABLE_HEAD_ROW`, `TABLE_CELL`, `${getTableRowClass(density)} [&_td]:py-0`, `tabIndex={0}` + Enter/Space, `StatusPill` y `RowActionMenu` revelado en hover/focus.
- [ ] Carga de listas/tablas/secciones con `<ModuleListSkeleton />` (cero spinners de pantalla completa; `Loader2` solo dentro de botones en mutación).
- [ ] Paginación con `<DirectoryPagination />` (server-side o `useClientPagination(..., 25)`).
- [ ] Drawers con `ResourceDetailDrawer` y todas las pestañas en estilo subrayado (`border-b-2 border-accent`).
- [ ] Fechas con `<RelativeTime />` o `formatUserDateTime` + `title={formatExactDate(...)}` (cero `toLocaleString` / `toLocaleDateString` crudos).
- [ ] Tokens semánticos 100 % y rutas registradas en el bloque estricto de `frontend/eslint.config.mjs`.
- [ ] Acciones de escritura protegidas con `AdminButton` / `useCapability` y borrados con `ConfirmDelete`.
- [ ] Cero emojis en todos los archivos tocados.
- [ ] Validación obligatoria en verde:
  - `npx eslint --max-warnings 0 <archivos>`
  - `npm run build` (`tsc && vite build`) sin errores
  - Verificación visual en modo oscuro y claro (si hubo cambios de tokens/layout).
