# Project: Batch Trip Bus Seat Reservation System

## Tech Stack
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4 (dark slate theme with teal accents), Lucide Icons.
- **Backend:** Supabase (PostgreSQL, RPC functions, Realtime subscriptions).
- **Hosting:** Netlify (`public/_redirects` for SPA routing).
- **Env Vars:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`.
- **Admin Auth:** Admin access uses Supabase email/password auth; admin-only writes are restricted to the `authenticated` role.

## Core Domain Rules
- **Dynamic Bus Layouts:** Never hardcode seat numbers or fixed row counts in React components. Render every bus from its `layout_matrix` JSONB grid (a 2D array of cells across 5 or 6 columns depending on coach mode).
- **Cell Types:**
  - `seat`: Interactive selectable cell with a unique `seat_code` (e.g., `"1A"`, `"1B"`).
  - `aisle`: Empty walk-through gap (non-selectable).
  - `door`: Non-selectable door indicator (e.g., Front Door, Rear Door) with `colSpan`.
  - `driver`: Non-selectable driver cabin indicator with `colSpan`.
- **Reservation Modes:**
  - `single`: 1 seat, 1 student (`student_id`, `student_name`).
  - `couple`: 2 adjacent seats in the **same row** (never separated by an `aisle`), 2 students.
- **Concurrency & Integrity:** All bookings must go through the PostgreSQL RPC `book_seats` using a shared `booking_group_id` so couple bookings are strictly atomic and duplicate seats or duplicate `student_id`s fail cleanly.