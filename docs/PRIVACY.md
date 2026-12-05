# AETHER Data Privacy & Retention Policy (DPDP Act Compliance)

This document outlines how AETHER handles citizen personal data in alignment with India's Digital Personal Data Protection (DPDP) Act, 2023.

## Data Collected
1. **Citizen Incident Reports (`citizen_reports`)**: Reporter name (optional/anonymous), incident description, ward location, and optional evidence photo.
2. **Citizen Alert Subscriptions (`citizen_subscriptions`)**: Phone number or email address, preferred language, and ward threshold.
3. **Advisory Interaction Logs (`advisory_logs`)**: Session ID, query text, and response.

## Logging & PII Protection
- Raw phone numbers and email addresses are **never** written to application logs; notification logs mask/hash recipient identifiers (`sha256` prefix).
- Unauthenticated public endpoints do not store IP addresses in long-term database tables; rate-limiting buckets expire automatically after 60 seconds (or 15 minutes for login lockouts).

## Retention & Deletion
- **Advisory Logs**: Retained for **90 days** for quality auditing, then purged.
- **Citizen Alert Subscriptions**: Retained until the user unsubscribes or requests erasure.
- **Uploaded Incident Photos**: Retained alongside the report lifecycle and purged when a report is archived.
