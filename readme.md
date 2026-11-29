# <Car lease api>

Backend service built with **TypeScript** and containerized with **Docker**, featuring a lease-duration and pricing booking engine, role-based administrative/executive reporting, background cron jobs, structured logging with **Pino**, and an automated endpoint lister across roughly **32 routes**.

---

## Key Features & Technical Highlights

* **TypeScript Architecture:** Built end-to-end in TypeScript for type safety across request handling, business logic, and data models.
* **Booking & Pricing Engine:** Handles lease time duration calculations and dynamic/computed booking price totals.
* **Role-Based Operations (`ADMIN` & `CEO`):** Dedicated endpoints for system metrics, user reports, and total internal revenue calculations.
* **Full Docker Containerization:** Runs cleanly in Docker—including background **cron jobs**—with consistent environment setup.
* **Image Upload Support:** Originally built as an early Docker integration test and retained as a core capability.
* **Structured Logging (Pino):** Fast, readable JSON/structured logs for request tracing, background tasks, and runtime diagnostics.
* **Endpoint Lister:** Automatically inspects and prints registered application routes on startup/inspection across the ~32 endpoints.

---

## API & Endpoints

* **Route Count:** ~32 endpoints covering core workflows, booking calculations, image uploads, and role-protected reporting/metrics.
* **Endpoint Lister:** Enabled in the application to surface all registered routes without manually maintaining a static list.
* **Postman Documentation (Work in Progress):**  
  https://the-thrill-7996611.postman.co/workspace/Bakre-Eniola's-Workspace~40d412b4-5527-4efa-814b-e2b02fce52f6/documentation/dFeEFecCB9A1f3dfD2ACFF8e  
  *(Note: Currently incomplete—only main route tests are included so far and will be expanded.)*

---

## Getting Started (Docker)

### Prerequisites

* Docker & Docker Compose
* `.env` file configured with your database, storage/upload, and app settings

### Run with Docker

1. Clone the repository:
   ```bash
   git clone <your-repo-url>
   cd <project-name>
