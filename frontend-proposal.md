# Frontend Proposal: AutoLease

**Status:** Product and implementation proposal
**Scope:** Customer and vehicle-owner web application, with a staged path to future vehicle sales
**Current state:** This repository contains the API only; no frontend framework or client application is present.

## 1. Product direction

Build a responsive web application that makes vehicle discovery, rental booking, account management, and owner inventory management clear and trustworthy. Keep the first release focused on rentals. Design the information architecture and domain boundaries so that vehicle sales can be introduced later without turning rental bookings into purchase orders or overloading rental pricing fields.

### Product principles

- Make availability, total price, fees, and booking terms visible before a customer commits.
- Treat payment and booking state as server-authoritative; the browser must not decide whether money moved or a booking is confirmed.
- Make every important action understandable, reversible where policy allows, and accompanied by a clear status.
- Support keyboard navigation, assistive technology, mobile screens, and slow or interrupted networks.
- Reuse visual components where appropriate, but keep rental and sale workflows separate.

## 2. Users and primary jobs

| User | Primary jobs |
|---|---|
| Visitor | Search the fleet, compare vehicles, inspect details and reviews, and understand rental terms before creating an account. |
| Customer | Manage profile, book an available vehicle, track upcoming and past rentals, review completed rentals, and inspect transaction history. |
| Vehicle owner | Add and maintain vehicles, photos, pricing, rental constraints, and availability; monitor bookings for their vehicles. |
| Administrator | Review platform activity, moderate users and listings, and inspect audit records. |
| Executive | Review high-level fleet and revenue reporting. |

Roles and capabilities should be loaded from the authenticated account/session; hiding a button in the UI is not authorization. The API must enforce every permission.

## 3. Proposed navigation and page map

### Public experience

- **Home:** Search entry point, featured fleet, concise explanation of rental process, trust and support information.
- **Browse vehicles:** Search/filter results with sort, pagination or load-more, and clear empty/error states.
- **Vehicle detail:** Image gallery, specifications, description, owner information, reviews, date selector, price breakdown, and booking call to action.
- **Sign in / Create account:** Accessible forms, password visibility toggle, validation, and generic authentication errors.
- **Help and policies:** Rental eligibility, cancellation and refund policy, privacy, terms, and contact/support information.

### Signed-in customer area

- **Dashboard:** Upcoming rental status and next action.
- **My bookings:** Upcoming, active, completed, and cancelled views.
- **Booking detail:** Vehicle, dates, status, price, cancellation/extension options where permitted, and related transaction information.
- **Wallet and transactions:** Balance and ledger display; show payment actions only when the backend flow is verified and available.
- **Profile and security:** Name, profile photo, account state, and password/security controls.
- **Reviews:** Create a review only when backend policy confirms eligibility, and view submitted reviews.

### Vehicle-owner area

- **Owner dashboard:** Inventory status, booking activity, and next actions.
- **My vehicles:** List, availability, and status filters.
- **Create/edit vehicle:** Validated fields, image upload previews, rental price and lease-length settings.
- **Vehicle booking calendar:** Requested, confirmed, active, and completed leases with explicit action permissions.

### Admin area

- **Overview:** Platform metrics and operational warnings.
- **Users:** Search and status filters; suspension and activation workflows with a required confirmation and reason.
- **Vehicles and reviews:** Moderation queue and audit-friendly actions.
- **Audit log:** Actor, action, target, time, and safe metadata with pagination.
- **Revenue report:** Restricted to the appropriate server-authorized roles.

Admin pages should not expose password hashes, recovery secrets, raw bank-account values, provider secrets, or other sensitive entity fields.

## 4. Core rental journeys

### Discover and book

1. Visitor enters a pickup/lease period and optional search filters.
2. Results display matching vehicles and clearly distinguish “available” from “availability not confirmed.”
3. Vehicle detail explains the day-counting rule, daily price, included fees, deposit/other charges, and cancellation policy.
4. Customer signs in or registers if required.
5. Before submission, the server validates dates, availability, price, account status, and funds/payment state.
6. The UI displays the result from the server: confirmed, awaiting payment, or failed. It never labels a booking paid based solely on a browser redirect.
7. The customer can open the booking details and see authoritative status and transaction reference.

### Manage a booking

- Show actions only when allowed for that booking status.
- Confirm cancellation with the refund amount and policy before submitting.
- For extensions, show the revised end date and authoritative additional charge before confirmation.
- Prevent duplicate submissions in the UI, while relying on server idempotency for correctness.
- On timeout, refresh booking state before offering a retry.

### Add a vehicle

1. Owner enters vehicle details and rental settings.
2. Client validates required fields for fast feedback; server validation remains authoritative.
3. Image upload shows file type/size rules, progress, preview, and retry/removal options.
4. Owner reviews the listing before publishing.
5. The resulting listing displays current status and any moderation or verification requirement.

## 5. Frontend architecture proposal

### Suggested stack

- React and TypeScript.
- Vite for a client-rendered application, unless server-rendered public vehicle discovery and SEO become a firm requirement; in that case, evaluate a React framework with server rendering before implementation.
- A typed API client generated from a maintained OpenAPI specification once the API contract is stabilized.
- A lightweight, accessible component system with design tokens and a documented component library.
- A query/cache layer for server state, with explicit invalidation after booking, vehicle, profile, and wallet mutations.
- A form library and schema validation for consistent client-side feedback.
- Unit/component tests plus browser-level end-to-end coverage for the critical journeys.

These are recommendations, not existing project dependencies. Confirm hosting, SEO requirements, design preferences, and team familiarity before selecting a framework or adding packages.

### Suggested folder structure

```text
frontend/
├── src/
│   ├── app/                 # App shell, routing, providers
│   ├── features/
│   │   ├── auth/
│   │   ├── vehicles/
│   │   ├── bookings/
│   │   ├── wallet/
│   │   ├── reviews/
│   │   ├── owner/
│   │   └── admin/
│   ├── components/          # Shared UI primitives
│   ├── lib/                 # API client, config, utilities
│   ├── routes/
│   └── styles/
└── tests/
```

Keep feature-specific data fetching, forms, and presentation together. Shared UI components should not embed business rules such as deciding that a booking is paid.

## 6. API integration contract

The current API routes are documented in the root [README](readme.md#api-reference). The frontend should initially use a thin API client that:

- Reads the API base URL from a public, non-secret build/runtime setting.
- Adds the bearer token only to protected requests.
- Normalizes error responses into a safe, user-facing message and a diagnostic request ID when available.
- Handles `401` by clearing stale client session state and returning the user to sign-in without losing non-sensitive navigation intent.
- Never stores provider secrets or trusts client-supplied role, price, balance, booking status, or owner ID.
- Treats a network timeout as an unknown outcome and refetches the relevant resource before retrying mutations.

### API work recommended before frontend integration

1. Publish a stable OpenAPI document with request/response schemas and error formats.
2. Standardize validation and error status codes.
3. Add booking availability and price-quote endpoints that return server-calculated totals before booking.
4. Add explicit booking status and payment lifecycle endpoints.
5. Correct role casing and account activation enforcement.
6. Add secure, revocable session handling and a modern password-reset flow.
7. Add pagination/filter contract consistency and safe DTO projections.
8. Add upload validation and clear file constraints to the API schema.

## 7. Design system and accessibility

### Visual direction

- Calm, premium, and practical rather than overly decorative.
- Neutral backgrounds with one high-contrast accent for primary actions.
- Vehicle photography is prominent; listing cards keep price, location, transmission, fuel type, and availability scannable.
- Distinguish statuses using text and icons as well as color.
- Use consistent spacing, typography scale, focus states, and button hierarchy.

### Accessibility requirements

- Semantic headings, landmarks, and form labels.
- Full keyboard navigation and visible focus.
- Accessible date pickers with a keyboard-operable alternative.
- Screen-reader announcements for async loading, upload progress, and form errors.
- Sufficient text and UI contrast; no meaning conveyed by color alone.
- Reduced-motion support and appropriately sized touch targets.
- Responsive layouts tested at mobile, tablet, and desktop breakpoints.

## 8. Security and privacy requirements

- Use HTTPS for all deployed traffic.
- Prefer secure, HttpOnly, SameSite cookies for browser sessions if the backend supports them; avoid long-lived tokens in local storage.
- If bearer tokens remain the chosen model, define short lifetimes, refresh/revocation, XSS protections, and secure storage before launch.
- Enforce authorization and ownership on the server for every mutation and private read.
- Never include secrets in frontend bundles. Paystack secret keys and Cloudinary API secrets are server-only.
- Restrict CORS to known frontend origins and protect cookie-authenticated requests against CSRF.
- Avoid logging tokens, passwords, bank details, personal recovery answers, and payment-provider payloads.
- Minimize personal data in browser state and clear it on sign-out/account deletion.
- Provide clear consent and privacy information before collecting identity or financial data.

## 9. Future vehicle-sale integration

Vehicle sales are a future product capability, not part of the current rental API. Build them as a separate domain so that a vehicle may have a rental listing, a sale listing, both, or neither according to explicit inventory policy.

### Separate concepts

Do not overload the current `Vehicle.dailyPrice` or `Booking` fields. Introduce separate entities and state machines, for example:

- **Vehicle asset:** The underlying vehicle identity and specification, if a shared asset model is eventually appropriate.
- **Rental listing:** Rental price, lease constraints, availability calendar, and rental status.
- **Sale listing:** Asking price, sale terms, seller, location, condition, ownership/inspection documents, and listing status.
- **Sale inquiry/offer:** Buyer interest, offer amount, expiry, negotiation status, and communication references.
- **Sale order:** Buyer, seller, agreed amount, fees/taxes, disclosures, delivery/collection method, and order status.
- **Sale payment:** Provider payment intent/reference, authorization/capture/refund state, and immutable ledger events.
- **Transfer record:** Required ownership paperwork, inspection, handover, and completion evidence.

Prefer a separate `sale_listings` table linked to a vehicle asset or seller, rather than a single `listingType` flag that forces rental and sale fields into one mutable record. Decide whether the same physical asset can be rented and sold concurrently; if not, encode a shared inventory lock or explicit availability policy.

### Proposed sales journey

1. Seller creates a sale listing and supplies vehicle details, sale price, photos, and required documents.
2. Platform verifies seller authority and listing content; listing can remain pending until review.
3. Buyer searches sale listings, reviews disclosures, and submits an inquiry or offer.
4. Seller accepts or rejects an offer; accepted offers reserve the listing for a short, explicit period.
5. Buyer completes identity/eligibility and payment steps using a supported payment provider.
6. Platform tracks payment authorization, capture, cancellation, refund, and settlement as explicit states.
7. Seller and buyer complete inspection and handover/registration steps.
8. Order completes only after required payment and transfer evidence is recorded.
9. Listing is atomically marked sold, removed from active search, and excluded from new rental bookings if inventory policy requires it.

The platform must define whether it acts as a marketplace, broker, or seller of record, and obtain legal, tax, consumer-protection, vehicle-title, and payment-provider guidance before designing final transaction rules.

### Proposed future UI

- Dedicated **Buy** navigation entry and `/buy` search page, separate from `/rent`.
- Sale-result cards display asking price and condition instead of daily rate and availability dates.
- Sale detail page presents seller identity/verification status, condition disclosures, inspection information, fees, and transfer steps.
- Buyer dashboard includes inquiries, offers, and purchase orders, separately from rental bookings.
- Seller dashboard includes draft, review-pending, active, reserved, sold, and withdrawn sale listings.
- Explicit confirmation screens summarize the agreement before accepting an offer or placing an order.
- Sale support and dispute-resolution surfaces differ from rental cancellation flows.

### Backend foundations required before sale launch

- Strong role and ownership enforcement, account verification, audit logging, and abuse reporting.
- A defined payment provider integration with signed webhooks, idempotency, reconciliation, and refund support.
- Durable transaction/order state machines and database constraints for one-time actions.
- Listing moderation and document access controls.
- Concurrency protection for offer acceptance and vehicle reservation.
- Search/filtering and separately designed public/private data projections.
- Policy and legal review for sales, taxes, title transfer, refunds, and disputes.

## 10. Delivery phases

### Phase 0 — API readiness

- Resolve the critical issues in [`fix.md`](fix.md).
- Stabilize API schemas and write integration tests.
- Decide session/token strategy, hosting, and payment lifecycle.
- Confirm existing product rules: booking dates, cancellations, fees, owner eligibility, and availability.

### Phase 1 — Rental discovery

- Responsive public home, vehicle search, filters, and vehicle detail.
- API client, loading/error/empty states, accessibility baseline.
- Read-only flow until availability and price quote semantics are reliable.

### Phase 2 — Customer rental workflow

- Sign-in and profile.
- Booking quote and confirmation screens.
- Customer booking list and details.
- Payment UI only after provider confirmation and idempotent backend behavior exist.

### Phase 3 — Owner and admin operations

- Owner vehicle CRUD and image upload.
- Owner booking views and actions.
- Admin review, moderation, audit-log, and metrics interfaces.
- Role-aware navigation backed by server-side authorization.

### Phase 4 — Vehicle sales discovery and transaction

- Validate marketplace business/legal model and inventory rules.
- Add separate sale APIs, entities, payment/order state machines, and tests.
- Add Buy search/detail and seller listing tools.
- Add offer, order, payment, transfer, and dispute experiences only after backend workflows are verified.

## 11. Acceptance criteria

- Every protected page handles loading, unauthenticated, forbidden, empty, and error states.
- The server remains the source of truth for permissions, prices, balances, booking availability, and transaction statuses.
- Booking retries cannot create duplicate charges or bookings.
- Sale inquiries/orders are stored separately from rental bookings.
- Concurrent sale acceptance cannot sell the same inventory twice.
- Accessibility checks cover keyboard use, focus, form errors, screen-reader announcements, and contrast.
- End-to-end tests cover public browse, authenticated booking, owner listing creation, and future sale purchase lifecycle.

## 12. Open product decisions

Resolve these with stakeholders before implementation:

- Is the service rental-only initially, or should the first public release include “Buy” discovery?
- Can an owner be a customer, a vehicle seller, or both under one account?
- What location, insurance, mileage, deposit, fee, tax, and cancellation rules apply to rentals?
- Are customers allowed to pay from a wallet, directly through a payment provider, or both?
- Will vehicle sales be direct seller-to-buyer, platform-assisted, or platform-owned inventory?
- Which countries and legal/identity verification requirements apply to future sales?
- Can one vehicle be listed for rent and sale at the same time?
- Which frontend hosting and rendering/SEO strategy fits the intended deployment?
