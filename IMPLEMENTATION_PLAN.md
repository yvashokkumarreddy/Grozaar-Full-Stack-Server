# Implementation Plan: Side-Menu Experience, API Performance, and Backend Feature

## Goals

1. Redesign the application experience reached from the side menu, not just the menu itself.
2. Measure and reduce request latency based on observed bottlenecks.
3. Add a backend feature that demonstrates practical ecommerce and concurrency skills.

Current product-import timing reported: **5,280.582 ms**. Treat this as a baseline for that flow, not as a target or a verified benchmark.

## Prerequisites and scope decisions

- The current workspace is the backend repository. The frontend repository or workspace is needed before implementing the side-menu and page-design work.
- Confirm which screens are included by “all designs”: initially assume every screen reachable through the side menu.
- Identify the frontend framework, existing design system, supported screen sizes, and any required visual references before choosing implementation details.
- Inventory existing product, order, cart, payment, and stock behavior before designing the new backend feature. Preserve existing behavior unless a change is agreed upon.
- Keep secrets out of the plan, source control, screenshots, and logs.

## Track A: Side menu and connected screen redesign

### A1. Establish the baseline

1. Inspect frontend routes and map every side-menu entry to its destination.
2. Record current behavior for each screen: role/access requirements, primary actions, forms, data dependencies, and navigation state.
3. Capture representative desktop and mobile views, if browser access and test data are available.
4. Note existing reusable components, styles, icons, and accessibility patterns.

**Deliverable:** route-to-screen inventory and a list of screens in scope.

### A2. Agree on the design direction

1. Define a consistent visual system for spacing, typography, color, borders, and common controls.
2. Decide sidebar behavior at desktop and mobile breakpoints (persistent sidebar, collapsible sidebar, or mobile drawer).
3. Define active, hover, focus, disabled, loading, empty, and error states.
4. Confirm any branding or visual references before broad page changes.

**Review gate:** approve the screen scope and design direction before applying it across the application.

### A3. Implement the navigation shell

1. Build or refine shared sidebar and page-shell components using existing project patterns.
2. Make navigation reflect the current route and preserve expected browser back/forward behavior.
3. Add accessible labels, keyboard navigation, focus handling, and responsive behavior.
4. Ensure the menu does not obscure page content or trap the user on smaller screens.

### A4. Update all in-scope screens

1. Apply shared layout, typography, spacing, and component styles consistently.
2. Preserve each screen’s existing actions and business behavior.
3. Improve content hierarchy so primary actions and important information are easy to find.
4. Add or standardize loading, empty, validation, and error states.
5. Check long tables, forms, and content for overflow and usable scrolling.

### A5. Verify the frontend

1. Run existing lint, type-check, and test commands.
2. Visit every side-menu destination at desktop and mobile sizes.
3. Verify active navigation, permissions, forms, dialogs, tables, and primary actions.
4. Check keyboard-only navigation and visible focus.
5. Compare screenshots or browser views against the approved design direction and fix regressions.

**Done when:** every in-scope menu destination is visually consistent, responsive, accessible, and retains its expected behavior.

## Track B: API request-time optimization

### B1. Establish measurable baselines

1. Identify the slow requests through browser network timings and backend logs.
2. For each important request, record endpoint, response status, response size, request count, and available p50/p95 latency.
3. Separate application/database time from external-service time where instrumentation allows.
4. Record the product-import timing separately; current reported baseline is about 5.28 seconds.

**Deliverable:** prioritized list of slow requests with a reproducible baseline.

### B2. Trace the bottlenecks

1. Follow each slow request through its route, controller, service, database queries, and external calls.
2. Look for repeated/N+1 queries, unnecessary fields or document hydration, sequential independent work, oversized responses, duplicate frontend requests, and slow third-party calls.
3. Use query timing or profiling where available; do not infer a database problem from total request time alone.
4. Confirm expected behavior and data freshness before considering caching or parallel execution.

### B3. Make targeted changes

1. Address the highest-impact measured bottleneck first.
2. Use existing project helpers and conventions; avoid broad rewrites or speculative caching.
3. Apply appropriate query projection, pagination, batching, or lean reads only where response behavior stays equivalent.
4. Parallelize only independent work and preserve ordering or write-safety constraints.
5. For frontend-triggered requests, consider request deduplication, debounce for search, and avoiding fetches for inactive screens where appropriate.
6. Preserve explicit error reporting and authorization behavior.

### B4. Re-measure and verify

1. Repeat the same measurements with comparable data and environment.
2. Compare p50/p95 and request count/response size where available.
3. Run focused tests, then broader checks if shared behavior changed.
4. Verify correctness for empty, large, duplicate, and failure cases relevant to the changed endpoint.
5. Document any improvements that depend on deployment configuration or external services.

**Done when:** each optimization has a before/after measurement and tests show that response semantics remain correct.

## Track C: Interview-oriented backend feature

### Proposed feature: idempotent checkout with inventory reservations

This feature is relevant to the ecommerce domain and demonstrates API design, data consistency, concurrency control, payment lifecycle handling, and testing. Its exact design must be based on the existing order and payment implementation.

### C1. Map current checkout behavior

1. Inspect cart, order, product stock, payment initiation, payment confirmation/webhook, and cancellation flows.
2. Identify where stock is currently checked and modified, and whether stock is represented per product, variant, or another entity.
3. Identify existing database transaction support and deployment constraints.
4. Document current order/payment states and existing duplicate-request protection.

**Review gate:** choose a reservation model and integration points before changing checkout behavior.

### C2. Define the API and data contract

1. Define how checkout receives an idempotency key and how long the key remains valid.
2. Store enough information to recognize a repeated request and return the original result.
3. Reject reuse of the same key with a different request payload.
4. Define reservation states and expiration behavior.
5. Define order state transitions for payment success, payment failure, cancellation, and expiration.
6. Decide how failures are surfaced without reporting a successful order or reservation prematurely.

### C3. Implement safe inventory reservation

1. Reserve stock atomically so concurrent checkouts cannot oversell.
2. Ensure reservation and order creation remain consistent; use MongoDB transactions if supported by the current deployment, otherwise agree on a recoverable state-based approach.
3. Make reservation confirmation and release idempotent so retries cannot decrement or restore stock more than once.
4. Release expired or cancelled reservations through a bounded background process or an existing worker mechanism.
5. Keep payment provider calls outside database transactions when required, and reconcile their outcomes through verified callbacks/webhooks.

### C4. Add focused tests

1. Repeating the same checkout request with the same key returns the original outcome and does not reserve stock twice.
2. Reusing a key with a different payload is rejected.
3. Concurrent requests for the last available units cannot oversell.
4. Payment success confirms a reservation once.
5. Payment failure, cancellation, and expiration release stock once.
6. Database or payment failures leave a recoverable, clearly reported state.

### C5. Document and validate

1. Document request/response shapes, idempotency behavior, and order/reservation states.
2. Run focused tests and existing backend checks.
3. Test against a development database configured like the intended deployment.
4. Confirm the migration or rollout strategy before enabling the behavior for existing users.

**Done when:** duplicate and concurrent checkout cases are safe, lifecycle transitions are tested, and the behavior is documented.

## Suggested execution order

1. Obtain the frontend workspace and confirm the screen scope/design direction.
2. Map current frontend routes and backend request timings in parallel.
3. Approve the side-menu/page design direction and the checkout/reservation data model.
4. Implement the shared navigation shell and measured API improvements in small, reviewable changes.
5. Implement the backend reservation and idempotency flow with focused tests.
6. Run frontend and backend verification, compare request timings, and review the final behavior before deployment.

## Items for review

- Which frontend repository/workspace should be used?
- Does “all designs” mean every side-menu screen, including authentication and detail views?
- Are there design references, branding rules, or target mobile breakpoints?
- Which API endpoints are currently slowest besides product import?
- Should inventory reservation/idempotent checkout be the backend feature, or should an alternate feature be considered?
