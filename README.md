# Batch Trip Seat Reservation System

A real-time, multi-bus seat reservation web application built for university batch trips. Designed for high-concurrency booking windows, it enforces atomic seat locking, supports single, couple, and group reservations, generates mobile-friendly PNG receipts, and provides an administrative console with dynamic coach layout editing and printable per-bus attendance sheets.

## Features

### Passenger Booking Experience
- **Live Seat Map & Multi-Bus Navigation:** Seat availability refreshes through Supabase Realtime broadcast subscription (`public_seat_updates`, `seat_changed` event), draft-aware polling/focus refresh, custom per-bus accent colors, and clear visual distinction between available, selected, backup/luggage, and booked seats (color-coded by Single, Couple, and Group bookings).
- **Three Flexible Booking Modes:**
  - **Single (`1` seat):** Reserve any active individual seat.
  - **Couple (`2` adjacent seats):** Automatically highlights and locks contiguous horizontal pairs in the same row across aisles/blocks.
  - **Group (`3+` seats):** Configurable minimum and maximum group sizes (up to full bus capacity) with combined group leader receipts.
- **Draft Protection & Mid-Booking Conflict Recovery:** Slot-based passenger state preserves entered names and index numbers if another user claims one of the selected seats mid-booking, while pausing background refreshes and guarding against accidental page reloads during active drafts.
- **Downloadable PNG Receipts & Booking Lookup:** Instant client-side PNG receipt generation (individual receipts, combined group leader receipts, and Bus Leader badges), plus a scrollable **"Check your booking"** lookup modal by university index number.
- **Privacy by Design:** Public views (`public_reservations`) expose seat assignments, names, booking types, and Bus Leader badges without leaking student index numbers (`student_id`).

### Organizer & Admin Console
- **Supabase Auth Protected Dashboard:** Restricted administrative interface backed by PostgreSQL Row-Level Security (RLS).
- **Dynamic Bus & Layout Builder:** Create, configure, and reorder coaches with preset (`Standard 2+2`, `3+2`, etc.) or custom row matrices, custom hex accent colors, registration numbers, and standby/hidden bus publication controls.
- **Backup / Luggage Seat Blocks:** Independently disable individual 2- or 3-seat blocks for luggage or standby capacity, enforced at both the UI and database RPC levels.
- **Bus Leader Assignment:** Designate one or more reserved passengers per bus as Bus Leaders with confirmation safeguards and automatic reset if reassigned to another bus.
- **Reservations Manager & Export Tools:** Search, filter, paginate (with customizable page sizes), reassign, or cancel bookings; export full manifests to CSV; generate pre-filled WhatsApp announcement templates; and print **1-page-per-bus A4 attendance reports** grouped by Groups, Couples, and Individuals with open pen-marking space and write-in rows matching backup seat capacity.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide React
- **Backend & Database:** Supabase (PostgreSQL, atomic PL/pgSQL RPCs, Row-Level Security, security-barrier views, Supabase Realtime broadcast channel)
- **Tooling:** Oxlint for linting (`npm run lint`)
- **Hosting:** Netlify SPA routing via `public/_redirects` (no `netlify.toml` in this repo)

## Architecture & Database Schema

```text
├── src/
│   ├── App.tsx                   # Main passenger flow, booking lookup, receipt download, /admin route
│   ├── main.tsx                  # React entry point
│   ├── index.css                 # Global Tailwind/theme styles
│   ├── components/
│   │   ├── AdminPanel.tsx        # Authenticated bus, layout, leader, settings, and reservation manager
│   │   ├── BookingPanel.tsx      # Single/Couple/Group form with draft/conflict recovery
│   │   ├── BookingTypeBadge.tsx  # Booking type badge UI
│   │   ├── BusSeatMap.tsx        # Interactive coach seat grid with live availability & leader badges
│   │   └── PolicyModal.tsx       # Policy/info modal
│   ├── hooks/
│   │   └── useBusData.ts         # Supabase data fetching, draft-aware polling & realtime sync
│   ├── lib/
│   │   ├── busColors.ts          # Bus accent color/theme helpers
│   │   ├── printableManifest.ts  # 1-page-per-bus A4 printable attendance sheet generator
│   │   ├── receiptGenerator.ts   # HTML5 Canvas PNG receipt & group summary renderer
│   │   ├── seatLayout.ts         # Layout/seat-block helpers (active, backup/disabled seats)
│   │   └── supabase.ts           # Supabase client and required env validation
│   └── types/
│       └── bus.ts                # Shared TypeScript interfaces for buses, seats, reservations
├── supabase/
│   ├── schema.sql                # Canonical PostgreSQL schema, views, triggers, RLS & RPC definitions
│   └── migrations/               # Incremental migrations (apply in chronological order)
│       ├── 20260602_seat_blocks_disabled.sql
│       ├── 20260603_standby_bus_visibility.sql
│       ├── 20260604_group_booking_settings.sql
│       └── 20260605_bus_leaders.sql
├── public/
│   ├── _redirects                # Netlify SPA fallback routing
│   ├── favicon.svg
│   ├── icons.svg
│   └── robots.txt
├── index.html
├── vite.config.ts
├── tsconfig.json
├── tsconfig.app.json
├── tsconfig.node.json
└── .oxlintrc.json
```

### Core Database Objects
- **`buses`:** Stores `name`, `registration_number`, `display_name`, `accent_color`, `is_active` (standby/visibility), and `layout_matrix` (JSONB grid supporting seats, aisles, doors, driver cells, and disabled backup/luggage seat blocks).
- **`reservations`:** Stores `bus_id`, `seat_code`, `student_id` (`UNIQUE`, normalized to uppercase and validated against `^[0-9]{6}[A-Za-z]$`), `student_name`, `booking_group_id`, `booking_type` (`single|couple|group`), and `is_bus_leader`.
- **`booking_settings`:** Single-row global configuration (`id = 1`) for `group_min_seats` and `group_max_seats`.
- **`public_reservations` (View):** Security-barrier public view exposing reservation metadata (`booking_type`, `is_bus_leader`, etc.) to anon/authenticated clients while keeping `student_id` private.
- **`book_seats` (RPC):** Atomic `SECURITY DEFINER` function that validates booking payloads, checks seat existence/active/backup status, enforces single/couple/group rules and group size limits, and prevents double-booking/index conflicts under concurrent load.
- **`lookup_booking_by_index` (RPC):** `SECURITY DEFINER` lookup used by booking lookup/receipt flows. It returns the matching reservation group for the queried student index while only revealing the queried student's own `student_id`; co-passengers' index numbers are masked/not exposed.
- **Triggers/Realtime support:** Database triggers enforce bus-hiding guards, automatic leader resets on bus reassignment, and realtime/broadcast notification support. The schema also drops `public.reservations` from `supabase_realtime` publication; the client listens on a broadcast channel.

## Getting Started

### Prerequisites
- Node.js `20+` and `npm`
- A [Supabase](https://supabase.com/) project

### 1. Clone & Install
```bash
git clone https://github.com/AkashGandhawa/batchtrip-bus-seating.git
cd batchtrip-bus-seating
npm install
```

### 2. Configure Environment Variables
Create a `.env.local` file in the project root:

```env
# Required
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key

# Optional: public URL printed on generated receipts (falls back to window.location.origin)
VITE_PUBLIC_SITE_URL=https://your-deployed-site.example
```

### 3. Initialize the Supabase Database
1. Open the **SQL Editor** in your Supabase dashboard.
2. Execute `supabase/schema.sql`. It contains the canonical schema, RLS/policies, RPCs, triggers, and seed layout.
3. If you are upgrading an existing database that was created before the latest schema, apply SQL files in `supabase/migrations/` in chronological order (the included files are `20260602_...` through `20260605_...`).
4. Create an admin user under **Authentication → Users** in Supabase to sign in to the Admin Console (`/admin`). Admin writes rely on authenticated Supabase access and RLS policies.

### 4. Run Locally
```bash
npm run dev
```

Other useful scripts from `package.json`:

```bash
npm run lint     # oxlint
npm run build    # tsc -b && vite build
npm run preview  # preview production build
```

## Deployment (Netlify)

1. Connect the repository to Netlify with the following build settings:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` under **Site configuration → Environment variables**. Add `VITE_PUBLIC_SITE_URL` too if you want receipts to show a canonical verify URL.
3. Ensure `public/_redirects` (`/* /index.html 200`) is present for client-side routing.
4. **Privacy note:** Do not commit the live batch trip deployment URL into `README.md` or tracked config files. Keep `VITE_PUBLIC_SITE_URL` set exclusively via Netlify's dashboard environment variables.

## License

This project is licensed under the [MIT License](LICENSE).