# Batch Trip Bus Seat Reservation System

A real-time, multi-bus reservation web app for university batch trips. The primary passenger experience is the **Bus-Selection Flow** (/): choose a bus, pick a booking mode, enter passenger details, and let the backend assign seats automatically. The legacy **Exact-Seat Booking View** remains available at [/v0](./docs/v0.md).

## Passenger Booking Experience (/)
- **Bus-first booking (no seat map):** Select an active bus card showing bus name/number, display name (when provided), registration (hidden until entered), leader(s), and remaining spots. Full buses can be locked for FCFS mode and scheduled buses show a live countdown before opening.
- **Booking modes:** **Single (1)**, **Couple (2 adjacent)**, or **Group (2+ passengers, configurable max)**. Group supports 2-person non-adjacent groups; Couple remains exactly 2 horizontally adjacent seats in the same row.
- **Automatic backend seat allocation:** On confirm, the app picks random active (non-backup) seats and calls the atomic ook_seats RPC. Seat-conflict/race conditions are retried automatically (fresh availability refetch + re-pick) while preserving typed passenger details.
- **Categorized passenger rosters (responsive, pill-based):** Per-bus roster shows **Groups, Couples, Individuals** with passenger names and Bus Leader badge only (no seat numbers shown).
- **Seat-free PNG receipts + lookup:** / receipts/confirmations hide seat numbers (bus-focused). The scrollable **"Check your booking"** index lookup modal looks up by university index number and shows bus/category details without exposing seat numbers on /.
- **Privacy by design:** Public data never exposes student index numbers (student_id) from public_reservations; lookup masks co-passenger index numbers.

## Organizer & Admin Console (/admin)
- **Supabase Auth + RLS protected admin dashboard.**
- **Per-bus scheduled opening:** opens_at + open_timezone (defaults to Asia/Colombo), shown as a live countdown on / and strictly enforced in PostgreSQL (ook_seats rejects bookings before open time).
- **First-come, first-serve full-bus locking:** lock_full_buses (default 	rue) blocks new bookings when a bus has no remaining active seats; / shows “Bus Full”.
- **Per-bus leader assignment:** Assign/unassign reserved passengers as bus leaders with confirmation prompts; leader badges appear on roster/cards.
- **Dual WhatsApp message templates:** Admin message composer includes bus-focused launch/reminder/final-call templates and /v0-specific templates.
- **Reservations manager:** Search/filter/paginate (custom page sizes), reassign/cancel reservations, export CSV, and manage booking settings.
- **Printable attendance reports:** 1-page-per-bus A4 attendance report (Groups/Couples/Individuals + backup write-in rows) and CSV export, with **“Hide seat allocation in report”** toggle (default 	rue).

## Architecture, Database & Setup

### Tech Stack
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide React
- **Backend:** Supabase (PostgreSQL, RPCs, RLS, security-barrier views, Realtime broadcast)
- **Tooling:** Oxlint (
pm run lint)
- **Hosting:** Netlify SPA routing (public/_redirects)

### File Tree (key files)
`	ext
├── src/
│   ├── App.tsx                   # / bus-selection flow + /v0 exact-seat flow + lookup/admin routing
│   ├── main.tsx
│   ├── index.css
│   ├── components/
│   │   ├── AdminPanel.tsx        # Admin dashboard, settings, leaders, reports/CSV, WhatsApp templates
│   │   ├── BookingPanel.tsx      # Bus-only + seat-map booking form, auto-allocation/retries, receipts
│   │   ├── BusPassengerRoster.tsx# Categorized roster (Groups/Couples/Individuals, names + leader badge)
│   │   ├── BusSeatMap.tsx        # /v0 exact-seat map
│   │   ├── BookingTypeBadge.tsx
│   │   └── PolicyModal.tsx
│   ├── hooks/
│   │   └── useBusData.ts         # Data fetch + realtime/poll refresh + booking settings
│   ├── lib/
│   │   ├── seatLayout.ts         # Seat/layout helpers + random/adjacent seat allocation
│   │   ├── receiptGenerator.ts   # PNG receipts (seat-hidden on /, seat-aware on /v0)
│   │   ├── printableManifest.ts  # 1-page-per-bus printable attendance report
│   │   ├── busColors.ts
│   │   └── supabase.ts
│   └── types/
│       └── bus.ts
├── supabase/
│   ├── schema.sql                # Canonical schema/RLS/RPC/views/triggers
│   └── migrations/
│       ├── 20260602_seat_blocks_disabled.sql
│       ├── 20260603_standby_bus_visibility.sql
│       ├── 20260604_group_booking_settings.sql
│       ├── 20260605_bus_leaders.sql
│       ├── 20260606_scheduled_open_and_fcfs.sql
│       └── 20260607_allow_two_person_groups.sql
├── public/_redirects
├── docs/v0.md                    # /v0 exact-seat view documentation
└── README.md
`

### Database / RPC Summary
- **uses**: bus identity/display (
ame, display_name, egistration_number, ccent_color), is_active, opens_at, open_timezone, and layout_matrix (JSONB seats/aisles/doors/driver/disabled backup blocks).
- **eservations**: us_id, seat_code, normalized unique student_id (^[0-9]{6}[A-Za-z]$), student_name, ooking_group_id, ooking_type (single|couple|group), is_bus_leader, timestamps.
- **ooking_settings** (single row id=1): group_min_seats (>=2), group_max_seats, lock_full_buses, hide_seats_in_report.
- **public_reservations (view)**: public-safe reservation projection (no student_id exposed).
- **ook_seats (RPC, atomic, SECURITY DEFINER)**: validates bus active/open/capacity, validates/allocates requested seats, enforces couple adjacency (2 same-row adjacent seats), supports group bookings (2+ / configurable max, including 2-person non-adjacent groups when p_booking_type='group'), prevents duplicate seat/index conflicts, inserts atomically.
- **lookup_booking_by_index (RPC, SECURITY DEFINER)**: returns the queried index’s booking/group; masks co-passenger index numbers (only the queried student’s own student_id is revealed).

### Local Setup
1. **Install**
   `ash
   git clone https://github.com/AkashGandhawa/batchtrip-bus-seating.git
   cd batchtrip-bus-seating
   npm install
   `
2. **Environment (.env.local)**
   `env
   VITE_SUPABASE_URL=https://your-project-id.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
   # Optional (used for receipt/verify links; falls back to window.location.origin)
   VITE_PUBLIC_SITE_URL=https://your-deployed-site.example
   `
3. **Supabase DB**
   - Run supabase/schema.sql in Supabase SQL Editor (canonical schema/RLS/RPC/views/triggers).
   - For existing DBs, apply supabase/migrations/*.sql in chronological order.
   - Create an admin user in Supabase Auth for /admin.
4. **Run**
   `ash
   npm run dev
   `

## Deployment (Netlify)
1. Build settings: **Build command** 
pm run build, **Publish directory** dist.
2. Set env vars in Netlify: VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY (and optionally VITE_PUBLIC_SITE_URL).
3. Keep public/_redirects (/* /index.html 200) for SPA routing.
4. **Privacy reminder:** do not commit the live deployment URL to tracked files/docs; keep VITE_PUBLIC_SITE_URL in Netlify environment variables only.

## Notes
- Main flow: / (bus-selection, auto seat allocation, seat-hidden receipts/roster)
- Exact-seat flow: /v0 (see [docs/v0.md](./docs/v0.md))
- Admin: /admin

## License
[MIT](LICENSE)
