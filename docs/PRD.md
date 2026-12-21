# Product Requirements Document: Quality ERP gap analysis and build plan

Prepared 8 December 2026 by Hamza Khan; progress updated 21 December 2026. Benchmarks Quality ERP against commercial QMS products, open-source options, ISO 9001:2026, and API Spec Q1 10th edition, and sets the build plan.

## Summary

Quality ERP fully covers 7 of the 27 capability areas buyers compare QMS products on, partly covers 9, and is missing 11. Its core (document control, audits, findings and CAPA) is already as rigorous as mid-market products, and its multi-company design and test coverage are ahead of most open-source options.

The gaps fall into three groups:

- **Blocking a first paying client:** no real email (invites, password reset, reminders), no production hosting or backups, no role-based permissions, no PDF output of documents and reports.
- **Blocking an API Q1 or ISO 9001:2026 certification audit:** no risk register or contingency planning, no management of change (MOC) for processes and equipment, no supplier management, no calibration, no competence matrix, no management review.
- **Expected by buyers comparing products:** dashboards and reports, global search, e-signatures with re-authentication, Word import, escalations, traceability of material test reports.

Recommended order: **Phase 0** makes the product sellable (about 4 weeks). **Phase 1** closes every certification-audit gap for API Q1 and ISO 9001 (about 14 weeks). **Phase 2** reaches parity with small-business leaders such as QT9 (about 10 weeks). **Phase 3** builds oil-and-gas differentiators. Effort assumes one developer working with Claude.

**Progress, 21 December 2026:** the security part of Phase 0 is largely done (PRs #13 to #16; details in [SECURITY_AUDIT.md](SECURITY_AUDIT.md)). Sign-in now uses server-side sessions in HttpOnly cookies with CSRF protection and real sign-out, accounts lock after 5 wrong passwords, seeded accounts must choose their own password, every pull request runs builds, dependency audits, and the API test suites in CI, and 14 of the 18 audit findings are fixed. The rest of Phase 0 (email and account activation, hosting and backups, role-based permissions, cloud file storage, PDF output, company settings, data import) has not started. Until email and account activation are built, invited members cannot sign in.

The positioning to protect: fast setup measured in days, API Q1-native workflows, and pricing below the roughly $12,000 a year where life-science QMS products start.

## What we compared against

The benchmark is eight commercial products, three open-source or low-cost options, and four standards. Life-science leaders set the bar for workflow depth; QT9 and the oil-and-gas specialists set it for an ISO/API manufacturer at our price point.

### Commercial products

| Product | Built for | G2 rating | Typical implementation | Price anchor |
| --- | --- | --- | --- | --- |
| [MasterControl](https://www.g2.com/products/mastercontrol-quality-management-system/reviews) | Regulated life sciences, end to end | 4.3 (500+ reviews) | 7 months | From about $25,000 a year ([GetApp](https://www.getapp.com/all-software/a/qt9-quality-management/)) |
| [Octave Reliance (ETQ)](https://g2.com/products/etq-reliance-qms/reviews) | Enterprise, no-code configuration of 40+ quality apps | 4.3 (600+ reviews) | 6 months | Quote only |
| [Qualio](https://www.g2.com/products/qualio/reviews) | Small and mid-size life sciences | 4.4 (700+ reviews) | 3 months | From $12,000 a year plus per-user fees ([SoftwareConnect](https://softwareconnect.com/roundups/best-qt9-qms-alternatives/)) |
| [Greenlight Guru](https://g2.com/categories/medical-qms?page=3) | Medical devices only | 4.5 (401 reviews) | Not published | Reported around $600 per user per month ([SoftwareConnect](https://softwareconnect.com/roundups/best-qt9-qms-alternatives/)) |
| [QT9 QMS](https://qt9software.com/qms/features) | Small manufacturers; 25+ modules included | 4.8 (125 reviews) | Not published | About $2,200 per concurrent user a year ([SoftwareConnect](https://softwareconnect.com/go/qt9-qms-ad9ea)) |
| [Intellect QMS](https://www.capterra.com/p/108528/Intellect/pricing/) | No-code QMS with AI and analytics | 4.6 on Capterra | Not published | From $19,000 a year ([SoftwareConnect](https://softwareconnect.com/go/qt9-qms-review-e64bc)) |
| [InterLink (Accupoint)](https://sourceforge.net/software/product/Acurx-QMS) | Oil and gas, API Spec Q1; 64+ modules | Not rated | Not published | Quote only |
| [QMS2GO](https://qms2go.com/api-q1) | Oilfield manufacturers, API Q1 10th edition and ISO 9001:2026 | Not rated | Marketed as weeks | Not published |

### Open-source and low-cost options

| Option | What it covers | Licence or price |
| --- | --- | --- |
| [OCA management-system](https://apps.odoo.com/apps/modules/18.0/mgmtsystem_audit) for Odoo | Nonconformities, actions, audits with checklists, management review, quality manual | AGPL-3, free; needs Odoo |
| [ERPNext Quality](https://docs.frappe.io/erpnext/v12/user/manual/en/quality-management) | Quality goals, procedures, reviews, actions, meetings, feedback; a nonconformance is a status field of Open, Resolved, or Cancelled ([docs](https://docs.frappe.io/erpnext/v13/user/manual/en/quality-management/non-conformance)) | GPL, free |
| [AminiTech ISO 9001 QMS](https://apps.odoo.com/apps/modules/20.0/aminitech_qms) for Odoo | Receiving inspection with AQL, lot hold, SPC charts, supplier evaluation, NC/CAPA, read acknowledgement, audits, management review, calibration, competence | $613 one-time add-on |

### Standards

| Standard | Status | What it adds for us |
| --- | --- | --- |
| ISO 9001:2026 | Published 16 September 2026, three-year transition from the 2015 edition ([NSF](https://www.nsf.org/knowledge-library/iso-90012026-published-on-september-16-2026-what-quality-leaders-need-to-know)) | Strengthened change management, clearer risks and opportunities, knowledge management, climate considerations ([LRQA](https://www.lrqa.com/en-gb/latest-news/iso-9001-revision-update-publication-date-confirmed/), [ANSI](https://blog.ansi.org/ansi/iso-fdis-9001-2026-qms-revision-updates/)) |
| API Spec Q1, 10th edition | Published 18 September 2023, effective 18 September 2024 ([API](https://API.org/-/media/Files/Certification/Monogram-APIQR/0_API-Monogram-APIQR/Advisories-Updates/Updates/API_Specification_Q1_10th_Edition_Transition_Notification_20230918.pdf)); 85+ new requirements and 5 new sections ([Techstreet](https://www.techstreet.com/api/products/1857602)) | Formal MOC, risk assessment and contingency planning, stricter calibration (including employee- and customer-owned equipment), heavier supplier control, limited exclusions ([API fact sheet](https://www.energytomorrow.org/-/media/Files/misc/gis-fact-sheets/API-Q1-ISO-9001-Factsheet-2024-50.pdf), [World Oil](https://worldoil.com/news/2024/2/1/api-specification-q1-the-significance-of-the-new-10th-edition)) |
| API Spec Q2 | Current edition 2021 ([API](https://api.org/products-and-services/standards/important-standards-announcements/pressreleasespecq1_10thed)) | Same model for service companies: service quality plans, competence, equipment, contingency, MOC |
| 21 CFR Part 11 | Current US rule ([eCFR](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11)) | Only binding for FDA-regulated customers; used here as the benchmark for e-signatures and audit trails |

## What users say about existing QMS tools

Reviewers reward ease of use, one connected system, and support; they punish clunky reporting and search, configuration effort, and long implementations. Each complaint below is a design rule for us.

| Theme | What reviewers report | Design rule for Quality ERP |
| --- | --- | --- |
| Ease of use wins | Qualio's most-cited strength is an intuitive interface (61 G2 reviews) ([G2](https://www.g2.com/products/qualio/reviews)); MasterControl is criticised for challenging usability and a learning curve ([Qualio comparison](https://www.qualio.com/blog/best-eqms-software-comparison?hsLang=en), [Capterra](https://www.capterra.com/p/148577/MasterControl/reviews/?page=2)) | Every workflow fits on one page with a visible progress strip and a single next action, as audits and CAPA already do |
| Clutter from unused fields | A MasterControl admin notes unused fields cannot be removed, confusing users ([Capterra](https://www.capterra.com/p/148577/MasterControl/reviews/?page=4)) | Optional sections collapse by default; each company can hide fields it does not use |
| Reporting is hard | ETQ reporting described as difficult and complex ([Gartner Peer Insights](https://external.pi.gpi.aws.gartner.com/reviews/product/etq-reliance)); MasterControl users cite reports and metrics; Qualio users cite inefficient reports ([Capterra](https://www.capterra.com/p/148577/MasterControl/reviews/?page=12), [Capterra](https://www.capterra.com/p/134050/Quality-Management-Software/reviews/?page=4)) | Ship ready-made dashboards and one-click Excel/PDF exports rather than a report builder |
| Search is weak | ETQ search makes users sift through too many options; Qualio search called clunky; MasterControl searches called limited ([Gartner](https://external.pi.gpi.aws.gartner.com/reviews/product/etq-reliance), [Capterra](https://www.capterra.com/p/134050/Quality-Management-Software/reviews/?page=2), [Capterra](https://www.capterra.com/p/148577/MasterControl/reviews/?page=14)) | One global search box across documents, findings, CAPAs, audits, suppliers, and equipment |
| Linking records helps | Qualio users like linking records with the @ symbol ([Software Advice](https://www.softwareadvice.com/capa/qualio-profile/reviews/)) | Type @ in any text box to link a document, finding, or CAPA |
| Document editing frustrates | Qualio users report table formatting and editor difficulties (16 reviews) ([G2](https://g2.com/products/qualio/reviews?page=4)) | Keep structured forms for procedures; accept Word and PDF uploads instead of building a word processor |
| Configuration is a project | ETQ customisation can feel overwhelming and ERP integration needed major custom development ([G2](https://www.g2.com/products/reliance/reviews)); QT9 setup called complex ([G2](https://g2.com/products/qt9-qms/reviews?page=2)) | Ship ISO 9001 and API Q1 defaults that work on day one; configuration is optional |
| MOC is painful | A MasterControl QC supervisor calls the MOC process far too difficult ([Capterra](https://www.capterra.com/p/148577/MasterControl/reviews/?page=13)) | MOC is one page with an impact checklist, not a multi-form chain |
| Implementation takes months | Average time to implement: MasterControl 7 months, ETQ 6, Qualio 3 ([G2](https://www.g2.com/products/mastercontrol-quality-management-system/reviews), [G2](https://www.g2.com/products/etq/reviews), [G2](https://www.g2.com/products/qualio/reviews?page=5)) | Target live in one week: CSV import of people, documents, suppliers, and equipment |
| Mobile is weak | ETQ reviewers ask for a better mobile platform ([TrustRadius](https://www.trustradius.com/products/etq-reliance/reviews)) | Every page usable on a phone; audits and inspections designed for shop-floor use |
| Calibration depth varies | QT9 users note limits in calibration options and record linking ([G2](https://g2.com/products/qt9-qms/reviews?page=2)) | Calibration records point-by-point readings and auto-raises a finding when out of tolerance |
| Support matters | Support is a top-three praise for Qualio, ETQ, and QT9 ([G2](https://www.g2.com/products/qualio/reviews), [G2](https://g2.com/products/etq-reliance-qms/reviews), [G2](https://g2.com/products/qt9-qms/reviews?page=2)) | In-app help on every page and a named contact for each client |

## Scorecard by capability area

Of 27 areas, 7 are strong, 9 partial, and 11 missing. Phase is when the gap closes in the roadmap below; a dash means no build is needed.

| # | Area | Quality ERP today | What the market offers | Rating | Phase |
| --- | --- | --- | --- | --- | --- |
| 1 | Document control, Levels 1 to 4 | Structured procedure form, master list, Prepared/Reviewed/Approved chain, versions, publication, attachments | Same, plus Word/PDF import, controlled PDF output, redline compare, external-documents register | Strong | 2 (extras) |
| 2 | Document change requests | Request, Management Representative review, original approval chain, new revision, release notice | Same | Strong | — |
| 3 | Periodic document review | Due queue, checklist, outcomes, next date, automatic change request | Same | Strong | — |
| 4 | Audits | Plan, team, checklist, findings, report, close, print | Annual programme calendar, clause coverage, checklist library, auditor independence, PDF report | Strong | 2 (extras) |
| 5 | Findings register | Audit findings, nonconformances, complaints, supplier issues; numbering, evidence, document links | Same, tied to customer and supplier records | Strong | 1 (links) |
| 6 | CAPA | Containment, root cause, actions, independent verifier, effectiveness check, reassignment, double-click safe | 8D and fishbone tools, due-date extension approval, scheduled effectiveness checks, trends, escalation | Strong | 2 (extras) |
| 7 | Multiple companies on one platform | Company isolation tested; platform console | Usually one deployment per company | Strong | — |
| 8 | Training and competence | Read-and-acknowledge task when a document is published | Competence matrix by job role, expiry dates, sessions, effectiveness, sign-off restricted to competent people | Partial | 1 |
| 9 | Forms and quality records | Template builder, records, attachments, form approval | Form revisions, scheduled logbooks, record review, retention, export | Partial | 2 |
| 10 | Nonconforming product control | Finding records the problem | Hold and quarantine, disposition (use as is, rework, scrap), concessions, cost of poor quality | Partial | 1 |
| 11 | Customer feedback and contract review | Complaints as findings with a typed customer name | Customer records, response deadlines, surveys, contract review | Partial | 1 |
| 12 | Notifications and escalation | In-app only | Email alerts, daily digests, overdue escalation | Partial | 0 |
| 13 | E-signatures and audit trail | Decisions recorded; every action logged | Password re-entry at signing, stated meaning, old and new values kept | Partial | 2 |
| 14 | Search | Filters on each list | Global full-text search | Partial | 2 |
| 15 | Evidence files | PDF, JPEG, PNG on local disk with content checks | Word and Excel, cloud storage, virus scanning, retention | Partial | 0 |
| 16 | Security and operations | Hashed passwords, server-side sessions in HttpOnly cookies with CSRF protection and sign-out, login lockout, forced first-sign-in password change, company isolation, CI with dependency audits and security tests | MFA, SSO, backups, monitoring, uptime commitments | Partial | 0 |
| 17 | Role-based permissions | Fixed rules: Tenant Admin or Management Representative leads quality | Roles and permissions each company assigns | Missing | 0 |
| 18 | Risk and opportunity register, contingency plans | None | Scored register, heat map, treatments, tested contingency plans | Missing | 1 |
| 19 | Management of change (processes, equipment, people, suppliers) | Documents only | Risk-assessed MOC with impact checklist and verification | Missing | 1 |
| 20 | Supplier management | Supplier named as free text on a finding | Approved supplier list, certificates, evaluations, supplier corrective action requests | Missing | 1 |
| 21 | Calibration and equipment | None | Equipment register, schedules, readings, out-of-tolerance impact | Missing | 1 |
| 22 | Management review and quality objectives | None | Inputs pulled from the system, decisions, actions, minutes; measured objectives | Missing | 1 |
| 23 | Dashboards and reports | Counts on the home page and registers | KPI dashboards, trends, Excel/PDF export | Missing | 2 |
| 24 | Material traceability | None | Material test reports, heat lots, serial numbers tied to jobs and inspections | Missing | 3 |
| 25 | Inspections, receiving, SPC | None | Receiving inspection with AQL sampling, lot hold, control charts | Missing | 3 |
| 26 | Design and development control | None | Design inputs, outputs, reviews, verification, validation | Missing | 3 |
| 27 | Integrations and single sign-on | None | REST API keys, webhooks, ERP links, Microsoft or Google sign-in | Missing | 3 |

AI assistance (Greenlight Guru's AI search, Intellect AI, QMS2GO) is marketed widely but not counted as an area; it sits in Phase 3.

## Where Quality ERP is already strong

Six advantages are worth protecting in every future build.

1. **Built around the ISO/API document hierarchy.** Levels 1 to 4, Prepared/Reviewed/Approved per document, Management Representative review of change requests, and periodic reviews that raise a change request by themselves. Life-science products are built around FDA vocabulary; open-source options have no approval chain at all (an ERPNext nonconformance is a status of Open, Resolved, or Cancelled).
2. **Workflow rules that hold up in an audit.** Reports cannot issue while a nonconformity lacks a finding, audits cannot close with open findings, a CAPA cannot close without an independent verifier, and two people acting at once cannot both succeed. 371 automated edge-case checks prove it.
3. **Many companies on one platform.** Company isolation is tested on every endpoint. This makes a low-price shared SaaS possible, where most competitors run per-customer deployments.
4. **Setup in days, not months.** No configuration project is needed; competitors average 3 to 7 months to implement.
5. **A modern, phone-ready interface.** One page per workflow, a progress strip, and a single next action, which addresses the usability complaints about older products.
6. **A full audit history.** Every create, decision, and state change is logged with who and when, visible to the Tenant Admin.

The nearest direct competitors for an API Q1 manufacturer are InterLink and QMS2GO. Both market traceability of material test reports and API-specific modules; that is the differentiation gap Phase 3 closes.

## Module build specs

Each new module follows the same pattern already proven in audits and CAPA: a reference number per company and year, a status flow with one next action, row locks on every change, notifications, audit-log entries, and an edge-case test suite. Clause numbers refer to ISO 9001:2015, whose structure the 2026 edition and API Q1 10th edition keep.

### 1. Risk and opportunity register, contingency plans

Phase 1 · about 2 weeks · ISO 9001 clause 6.1; API Q1 risk assessment and contingency planning.

- **Risk record:** reference RSK-2026-001; kind (risk or opportunity); category (supply, process, product, people, equipment, regulatory, HSE, information security); process or department; title, cause, effect; likelihood 1–5 and severity 1–5; score = likelihood × severity; rating from the company matrix; existing controls; treatment (accept, mitigate, transfer, avoid; exploit for opportunities); owner; residual likelihood and severity; review due date; status (open, treating, monitoring, closed); links to findings, MOCs, and documents.
- **Risk actions:** description, owner, due date, completion note, as CAPA actions work today.
- **Company risk matrix:** default bands Low 1–6, Medium 8–12, High 15–25; review intervals High 90 days, Medium 180, Low 365; each company can change them.
- **Contingency plan:** reference CP-2026-001; scenario (supplier failure, key equipment breakdown, loss of a key person, utility or IT outage, logistics disruption); linked risks; trigger; immediate actions; responsible people; alternate suppliers or equipment; customer communication; target recovery time; last tested; next test due; status.
- **Contingency test:** date, type (tabletop or live), participants, result, lessons, follow-up actions.
- **Screens:** register with a 5×5 heat map whose cells filter the list; filters by process, rating, owner, and overdue review; risk page showing inherent versus residual score; contingency plan page with “Record a test”.
- **Rules:** a High risk cannot be accepted without a quality lead's written approval; residual score cannot exceed inherent score; risks are closed, never deleted; a finding or MOC can raise or link a risk; overdue reviews reach the owner's home page and email.
- **Done when:** heat-map counts match the filtered list; every score change keeps old and new values in the audit log; isolation and role tests pass.

### 2. Management of change (MOC)

Phase 1 · about 2 weeks · ISO 9001 clauses 6.3 and 8.5.6; API Q1 formal MOC.

- **MOC record:** reference MOC-2026-001; type (process, equipment, material, supplier, personnel or organisation, design, software, facility); permanent or temporary with an end date; title, reason, description; affected documents, processes, products, equipment, and suppliers; risk assessment (linked risk or inline before/after score); requester, owner, ordered approvers.
- **Impact checklist,** each answered yes or no with a note: product conformity; customer requirements; customer notification or approval; API Monogram or licence impact; documents to revise; training needed; equipment and calibration; suppliers; health, safety, and environment.
- **Status flow:** Draft → Assessment → Approval → Implementation → Verification → Closed, plus Rejected and Cancelled.
- **Tasks created from the checklist:** “revise document” opens a linked document change request; “training needed” creates training tasks; “notify customer” requires an uploaded evidence file.
- **Rules:** approval cannot start until every checklist item is answered and risk is assessed; a High residual risk also needs Tenant Admin approval; implementation cannot start before approval; verification is by someone other than the requester; a temporary MOC emails its owner 14 and 3 days before its end date and asks to extend, make permanent, or revert; closing needs every task done and a verification note.
- **Screens:** one page with a progress strip, as CAPA has; register with filters; home-page items for approvers and task owners.
- **Done when:** every transition has 403/409 tests; linked change requests and training tasks appear; the expiry reminder job is tested with a fake clock.

### 3. Supplier management

Phase 1 · about 2.5 weeks · ISO 9001 clause 8.4; API Q1 supplier selection and evaluation.

- **Supplier record:** code, name, address, contacts; type (material, outsourced process such as heat treatment, coating, NDT, or machining, calibration lab, service, distributor); scope supplied; criticality (critical, major, minor); status (prospect, approved, conditional, suspended, disqualified); approval basis (site audit, API Q1 or ISO 9001 certificate, first-article inspection, questionnaire, history); approved by and date; next evaluation due.
- **Certificates:** standard, number, issuer, expiry date, file.
- **Evaluations:** period; quality score from the supplier's finding rate; delivery score (entered by hand until receiving exists); responsiveness; weighted total; outcome.
- **Links:** supplier audits and supplier-issue findings point to the supplier record instead of free text; existing names are migrated.
- **Supplier corrective action request (SCAR):** from a supplier-issue finding, a quality lead emails a one-time secure link; the supplier enters containment, root cause, and actions with evidence; the quality lead accepts or returns it.
- **Screens:** approved supplier list with status chips and an expiring-certificates panel; supplier page with certificates, findings, audits, evaluations, and score trend.
- **Rules:** certificate alerts at 60, 30, and 0 days; an expired required certificate makes the supplier conditional automatically; critical suppliers are evaluated every 12 months by default; suspended suppliers cannot be chosen on new records; a SCAR link works once and expires after 30 days, and shows nothing but its own request.
- **Done when:** the free-text migration is verified; link expiry and scope are tested; isolation tests cover suppliers.

### 4. Calibration and equipment

Phase 1 · about 2 weeks · ISO 9001 clause 7.1.5; API Q1 calibration, including employee-, customer-, and third-party-owned equipment.

- **Equipment record:** asset tag, name, type, manufacturer, model, serial number, location; ownership (company, employee, customer, third party, rented) and owner name; range, resolution, tolerance; calibration required; interval in days; method (internal procedure link, or external lab chosen from suppliers); status (in service, due soon, overdue, out of service, quarantined, retired); last calibrated and next due.
- **Calibration record:** date; performed by (person or lab); reference standard used and its certificate validity; conditions; readings with nominal, as-found, as-left, tolerance, and pass/fail per point; result (pass, fail, adjusted); certificate file; next due date.
- **Rules:** an as-found reading out of tolerance raises a nonconformance automatically, with a required assessment of product measured since the last good calibration; a calibration cannot cite an expired reference standard; a nightly job sets due-soon and overdue statuses and emails owners; overdue or quarantined equipment shows red wherever it is selected; employee-owned equipment needs calibration evidence before use.
- **Screens:** register with a due-date calendar; equipment page with history and a readings chart; printable label with a QR code that opens the equipment page.
- **Done when:** the out-of-tolerance path creates a linked finding; the nightly status job is tested; labels print on A4 and label stock.

### 5. Training and competence matrix

Phase 1 · about 2 weeks · ISO 9001 clause 7.2; API Q1 competence.

- **Job roles:** name, department, required competences, required documents to read.
- **Competences:** name, type (qualification, skill, certification such as NDT Level II or welding), validity in months, evidence required.
- **Person competence:** person, competence, method (course, on-the-job, certificate, assessment), achieved date, expiry date, assessed by, evidence file.
- **Training sessions:** topic, trainer, date, attendees, materials, attendance sign-off, effectiveness check date and result.
- **Matrix view:** people × competences, coloured current, expiring within 30 days, expired, or missing; filter by department or role; export to Excel.
- **Rules:** assigning a person a job role creates their missing competences and read tasks; expiry alerts at 30 days and on the day; sign-off can be limited by competence (for example, only people with “Internal auditor” can lead an audit, and an auditor cannot audit their own department).
- **Done when:** existing read-and-acknowledge tasks show in the matrix; the auditor-competence rule is enforced in the audit plan.

### 6. Management review and quality objectives

Phase 1 · about 1.5 weeks · ISO 9001 clauses 6.2 and 9.3.

- **Quality objective:** title, process, measure, target, unit, frequency, owner, measurements by period, status (on track, at risk, off track) worked out from target.
- **Management review:** reference MR-2026-01; date; attendees; inputs captured as a snapshot when the meeting opens (audit results, findings by source, CAPA status and overdue counts, customer feedback, supplier performance, objectives, top risks, resources, actions from the last review); a discussion note per input; outputs (decisions, improvement actions with owner and due date, resource needs, changes to the QMS); status Planned → Held → Closed.
- **Rules:** a review cannot close until every input has a note and every action has an owner; actions appear in owners' home pages; minutes export to PDF with attendee sign-off.
- **Done when:** the snapshot does not change when later data changes; the PDF includes every input.

### 7. Nonconforming product control

Phase 1 · about 1 week · ISO 9001 clause 8.7; API Q1 control of nonconforming product.

- **Product fields on nonconformance findings:** part number, description, quantity affected, serial or heat numbers, location, hold tag number.
- **Disposition:** use as is, rework, repair, scrap, return to supplier, regrade; disposition by and date; concession record when the customer must approve; re-inspection result after rework or repair.
- **Cost of poor quality:** scrap, rework hours and rate, sorting, freight; totals feed dashboards.
- **Rules:** a product finding cannot close until disposition is recorded; use-as-is and repair require a quality-lead signature and, where the contract requires, customer concession evidence; reworked product needs a passing re-inspection.

### 8. Customers, complaints, and contract review

Phase 1 · about 1.5 weeks · ISO 9001 clauses 8.2 and 9.1.2.

- **Customer record:** code, name, contacts, customer-specific requirements (linked documents), complaint history.
- **Complaint handling:** acknowledge-by and respond-by dates (defaults 2 and 10 working days); response letter generated as PDF from the finding and CAPA.
- **Satisfaction surveys:** simple score and comment per customer per period, feeding management review.
- **Contract review:** requirements captured, capability and capacity checked, risks noted, deviations agreed, sign-off before acceptance; linked to the customer.
- **Rules:** complaints must pick a customer from the list (free text migrated); overdue acknowledgements escalate.

### 9. Improvements to existing modules

Phase 2 unless marked.

- **Documents:** Word and PDF upload as the controlled content (Phase 0 for PDF output); controlled PDF output with header, revision, approvals, and an “uncontrolled when printed” footer; read-receipt dashboard showing who has not read the current revision; redline comparison between revisions; external-documents register (API specifications, customer specifications) with revision tracking; per-company numbering schemes; obsolete archive view; bulk import of existing documents.
- **Forms and records:** new revisions of an approved form; scheduled logbooks (daily, weekly checks) with missed-entry alerts; record review and approval; retention period per form; CSV and Excel export.
- **Audits:** annual programme calendar with a process × clause coverage grid; reusable checklist library; evidence files on checklist items; audit report PDF with signatures; opening and closing meeting records; certification-body audit findings entered in bulk.
- **CAPA:** email reminders and escalation to the quality lead when overdue; due-date extension request with reason and approval instead of a silent date change; guided 5 Whys, fishbone, and 8D templates; effectiveness check scheduled for a later date (for example 30 or 90 days); evidence files on actions; “revise procedure” action that opens a linked document change request; recurrence warning when the same part, supplier, or customer repeats within 12 months; trend charts by source, severity, process, supplier, and customer.

### 10. Phase 3 differentiators

- **Material traceability:** receipts with purchase order, supplier, heat or lot number, material test report file, verified-by; jobs and serial numbers; final inspection records that show the MTR for each serialised part in one click, as QMS2GO markets ([QMS2GO](https://qms2go.com/api-q1)).
- **Inspections and SPC:** receiving inspection with ISO 2859-1 AQL sample sizes, lot hold and release, and control charts with Cp and Cpk, as the AminiTech Odoo add-on offers ([Odoo Apps](https://apps.odoo.com/apps/modules/14.0/aminitech_qms)).
- **Design and development:** inputs, outputs, reviews, verification, validation, and design changes; API Q1 allows excluding design only with justification.
- **Supplier and customer portals:** suppliers keep certificates current and answer SCARs; customers see complaint status and controlled documents shared with them.
- **AI assistance:** global question answering over the QMS, root-cause suggestions from similar findings, first drafts of procedures, summaries for management review.

## Platform gaps

Rows marked Phase 0 block a paying client; the rest are what buyers check during a demo or a security questionnaire.

| Area | What to build | Done when | Phase |
| --- | --- | --- | --- |
| Email and accounts | Email provider (for example Amazon SES or Resend) with templates for every in-app notification; invitation with account activation (today invited members have no way to set a password); forgot-password and reset; daily digest; per-user email preferences; bounce handling. Password change and the forced first-sign-in change already exist | An invited member sets a password from the email and signs in; every notification type sends; resets expire after 1 hour | 0 |
| Production hosting and backups | Production and staging environments; managed PostgreSQL with daily backups and point-in-time recovery; monthly restore drill; error tracking (for example Sentry); uptime monitor; structured logs; fix the unsaved procedure department field (`start:prod` is fixed). The frontend and API must share a registrable domain (for example `app.` and `api.` of one domain) so the session cookie is sent | A restore to staging from last night's backup succeeds; alerts reach you within 5 minutes of downtime | 0 |
| Role-based permissions | Roles each company assigns (Quality Manager, Document Controller, Auditor, Approver, Employee, Viewer) and a permission matrix replacing the fixed “Tenant Admin or Management Representative” rule; department on every user | Every endpoint checks a permission, not a designation; the edge-case suites run per role | 0 |
| Security basics | **Done:** CORS limited to the app's own domains; login lockout after 5 failures for 15 minutes; 12-character password policy; server-side sessions with revocation on sign-out, password change, and suspension; 2-hour idle timeout; sign-in throttling; security headers and nonce-based CSP; dependency audit on every pull request and weekly Dependabot updates. **Left:** rate limiting on the whole API, alerts on bursts of failed sign-ins, an external scan | An external scan shows no high findings; a revoked session stops working immediately (done) | 0 |
| PDF output | Server-side PDF for procedures, audit reports, CAPA and finding reports, management review minutes; controlled header and footer | PDFs match the screen and carry revision, approvals, and print date | 0 |
| MFA and single sign-on | Authenticator-app MFA, required for admins; Microsoft and Google sign-in | A Tenant Admin can require MFA for all members | 2 |
| E-signatures | Password re-entry at every approval, verification, and release; a stated meaning (reviewed, approved, verified effective, released); name, date, time, and meaning printed on screen and in PDFs; signature bound to the exact record version | Matches 21 CFR 11.50, 11.70, and 11.200 ([eCFR](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11)) | 2 |
| Audit trail detail | Old and new values for every field change, never overwritten; export of the trail per record | Matches 21 CFR 11.10(e): changes do not obscure prior information | 2 |
| Files | Cloud object storage; Word and Excel files; virus scanning on upload; retention period and legal hold; short-lived download links | An infected test file is rejected; retention blocks deletion | 0 storage, 2 rest |
| Dashboards and exports | Ready-made dashboards: open and overdue CAPA by age, findings by source and severity per month, audit programme completion, training compliance %, document reviews overdue, supplier scores, cost of poor quality; Excel and PDF export on every register | Each number on a dashboard opens the filtered list behind it | 2 |
| Search and links | Global search across documents, findings, CAPAs, audits, risks, suppliers, equipment (PostgreSQL full-text); @-mentions that link records | A search for a control number or supplier name finds it in under a second | 2 |
| Data import | CSV templates and import screens for people, documents with files, suppliers, equipment, open findings | A new client with 200 documents and 50 people is live in one working day | 0 |
| Company settings | Time zone and working days per company for due dates and reminders; logo on PDFs | Reminders fire at 9:00 in the company's time zone | 0 |
| Billing | Plans, seat counts, invoices, trial period in the Platform Admin console | A company can be put on a plan and invoiced | 2 |
| Integrations | REST API keys per company, webhooks on record events, connectors to common ERPs later | An API key reads findings for its own company only | 3 |

## Roadmap

About 28 developer-weeks take Quality ERP from today to parity with QT9 for ISO and API buyers; Phase 1 is the one that makes a client's certification audit pass.

```mermaid
gantt
    title Audit-ready by mid-April 2027 if building starts on 14 December
    dateFormat YYYY-MM-DD
    axisFormat %b %Y
    section Phase 0 · Sellable
    Email, invites, hosting, roles, security, PDFs, import, storage (about 4 weeks) :p0, 2026-12-14, 2027-01-08
    Gate - pilot client live :milestone, g0, 2027-01-08, 0d
    section Phase 1 · Audit-ready
    Risk, MOC, suppliers, calibration, training, NC product, customers, management review (about 14 weeks) :crit, p1, 2027-01-11, 2027-04-16
    Gate - mock certification audit finds no system gaps :milestone, g1, 2027-04-16, 0d
    section Phase 2 · Competitive
    Dashboards, search, e-signatures, MFA, CAPA and audit extras, Word import, billing (about 10 weeks) :p2, 2027-04-19, 2027-06-25
    Gate - parity with QT9 core modules :milestone, g2, 2027-06-25, 0d
    section Phase 3 · Differentiate
    MTR traceability, inspections and SPC, design control, portals, AI (ongoing) :p3, 2027-06-28, 2027-09-30
```

Each gate is checked before the next phase starts: Phase 1 ends with a mock audit against every ISO 9001:2026 and API Q1 clause, with no clause lacking a system record.

| Phase | Build order | Effort (developer-weeks) |
| --- | --- | --- |
| 0 · Sellable | Hosting and backups → email and accounts → security basics (mostly done) → role-based permissions → cloud file storage → company settings → PDF output → data import | 4 |
| 1 · Audit-ready | Risk and contingency → MOC → supplier management → calibration → training and competence → nonconforming product → customers and contract review → management review (last, because it pulls from all the others) | 14 |
| 2 · Competitive | Dashboards and exports → global search → e-signatures and field-level audit trail → MFA and single sign-on → CAPA and audit improvements → document and form improvements → billing | 10 |
| 3 · Differentiate | Material traceability → inspections and SPC → design control → portals → integrations → AI assistance | Ongoing |

## Forms and templates

API publishes no blank operational forms; each company writes its own. API's free audit tools, led by the FM-198 audit report form, give the clause map for a starter library of about 15 Level 4 forms and an API Q1 internal-audit checklist that Quality ERP should ship.

### What API publishes for free

All from the [Monogram/APIQR resources page](https://www.api.org/products-and-services/api-monogram-and-apiqr/resources); the standards themselves are paid (API Spec Q1 is $140 as a PDF on [Techstreet](https://www.techstreet.com/api/products/1531685)).

| Document | What it is | Use in Quality ERP |
| --- | --- | --- |
| FM-186 API Spec Q1 10th Edition Conformity Matrix (Excel) | Q1 requirements mapped for conformity checks | Clause list for the clause-coverage grid and compliance register |
| FM-190 API Spec Q2 3rd Edition Conformity Matrix (Excel) | Same for service companies | Clause list for Q2 customers |
| FM-198 Q1/ISO 9001 Audit Report Form | API's own audit report; its footnote forbids the API logo when an organization uses it internally | Layout for the internal-audit checklist and report |
| FM-198 Q2/ISO 9001 Audit Report Form | Same for API Spec Q2 | Q2 audit checklist |
| FM-112 Audit Response Instructions | How to respond to audit nonconformities | Guidance text in the finding and CAPA pages |
| WI-2016, WI-2021, WI-2022, WI-2025 | Guides for auditing welding, liquid penetrant, magnetic particle, and ultrasonic testing | Special-process audit checklists |

### Structure of the FM-198 Q1 audit report form

[FM-198](https://www.api.org:443/-/media/Files/Certification/Monogram-APIQR/0_API-Monogram-APIQR/Resources/API_FM-198_Q1_ISO%209001_Audit%20Report%20Form_20231123.pdf) is 18 pages, for API Spec Q1 10th edition with optional ISO 9001:2015 criteria.

- **Clauses audited:** 4.1–4.5 (QMS, management responsibility, competence, documentation, records); 5.1 contract review, 5.2 planning, 5.3 risk management, 5.4 design, 5.5 purchasing, 5.6 control of product realization, 5.7 product release, 5.8 TMMDE (test, measuring, and monitoring equipment), 5.9 nonconforming product, 5.10 management of change; 6.1–6.5 (customer satisfaction, internal audit, data analysis, improvement, management review).
- **Columns:** Requirement · Objective Evidence/Comments · Finding #.
- **Closing pages:** findings summary (major systemic, minor isolated), audit time table, auditor conclusion with signature blocks, opening and closing meeting attendance sheet.

This matches the audit module's checklist (question, result, notes, finding) closely; the extras to add are the time table, the attendance sheet, and the major/minor summary.

### Rules for using outside templates

- Ship clause numbers with short questions written in our own words; never copy API or ISO requirement text, which is copyrighted (the API site carries “© Copyright 2026 API. All Rights Reserved.”). Each customer can paste wording from their own licensed copy.
- Do not bundle commercial ISO template kits: they are typically licensed to one company and must be bought again per client ([example licence](https://iso-9001-checklist.co.uk/faqs/license-and-updates.htm)).
- Check the terms of free kits such as Oxebridge before reusing anything; its reference version dates from June 2020 ([comparison](https://iso-9001-checklist.co.uk/quality-manual-template.htm)).

### The procedure template already in the repo

`Template # 01.docx` is a Level 2 procedure template, not a fill-in form: a header (title, MSP # XX, Rev. XX, Page X of Y), a sign-off block (Prepared By, Reviewed By, Approved By, Rev. Date, Process Owner), revision history, seven sections (Purpose to Compliance Note), and registers for records (FR # XX), related documents (MSP # XX), and standards clauses. The app already models this structure. Its default compliance register cites API Spec Q2 2nd Edition and ISO 9001:2015; update the defaults to Q2 3rd Edition, Q1 10th Edition, and ISO 9001:2026.

### Starter form library

Ship these as approved Level 4 templates each company can copy and adapt, numbered FR-xx to match the procedure template's records register and tagged with the Q1 clause they evidence.

| Q1 clause | Form | Phase |
| --- | --- | --- |
| 4.3 | Training record; competency matrix | 1 |
| 4.4 / 4.5 | Document master list; record retention matrix | 0 |
| 5.1 | Contract review record | 1 |
| 5.3 | Risk assessment; contingency plan | 1 |
| 5.4 | Design review record | 3 |
| 5.5 | Supplier evaluation; approved supplier list; receiving inspection with material test report check | 1 |
| 5.7 | Final inspection and product release | 1 |
| 5.8 | Equipment register; calibration record | 1 |
| 5.9 | Nonconforming product report with disposition | 1 |
| 5.10 | Management of change form | 1 |
| 6.2 | Customer feedback log; internal audit plan, checklist, and report | 0 |
| 6.4 | Corrective action request | 0 |
| 6.5 | Management review agenda and minutes | 1 |

Where Phase 1 builds a dedicated module (risk, MOC, suppliers, calibration, competence, management review), the form is the interim version and its fields seed that module. Alongside the library, ship a ready-made “API Q1 10th edition internal audit” checklist in the audit module, laid out like FM-198, in Phase 0.

## Sources

Ratings, prices, and implementation times are as shown on these pages in December 2026; vendor prices are third-party estimates unless marked.

- Products and reviews: [G2 MasterControl](https://www.g2.com/products/mastercontrol-quality-management-system/reviews) · [Capterra MasterControl](https://www.capterra.com/p/148577/MasterControl/reviews) · [G2 Octave Reliance](https://g2.com/products/etq-reliance-qms/reviews) · [Gartner Peer Insights ETQ](https://external.pi.gpi.aws.gartner.com/reviews/product/etq-reliance) · [TrustRadius ETQ](https://www.trustradius.com/products/etq-reliance/reviews) · [G2 Qualio](https://www.g2.com/products/qualio/reviews) · [Capterra Qualio](https://www.capterra.com/p/134050/Quality-Management-Software/reviews/) · [Software Advice Qualio](https://www.softwareadvice.com/capa/qualio-profile/reviews/) · [G2 QT9](https://g2.com/products/qt9-qms/reviews?page=2) · [QT9 features](https://qt9software.com/qms/features) · [G2 medical QMS category](https://g2.com/categories/medical-qms?page=3) · [Qualio eQMS comparison](https://www.qualio.com/blog/best-eqms-software-comparison?hsLang=en)
- Pricing: [SoftwareConnect QT9 alternatives](https://softwareconnect.com/roundups/best-qt9-qms-alternatives/) · [SoftwareConnect QT9 pricing](https://softwareconnect.com/go/qt9-qms-ad9ea) · [SoftwareConnect Intellect](https://softwareconnect.com/go/qt9-qms-review-e64bc) · [GetApp](https://www.getapp.com/all-software/a/qt9-quality-management/) · [Capterra Intellect pricing](https://www.capterra.com/p/108528/Intellect/pricing/)
- Oil and gas specialists: [QMS2GO API Q1](https://qms2go.com/api-q1) · [InterLink and Acurx on SourceForge](https://sourceforge.net/software/product/Acurx-QMS)
- Open source and add-ons: [OCA Management System – Audit](https://apps.odoo.com/apps/modules/18.0/mgmtsystem_audit) · [OCA Management System – Review](https://apps.odoo.com/apps/modules/14.0/mgmtsystem_review) · [OCA Nonconformity](https://apps.odoo.com/apps/modules/16.0/mgmtsystem_nonconformity) · [ERPNext Quality](https://docs.frappe.io/erpnext/v12/user/manual/en/quality-management) · [ERPNext Non Conformance](https://docs.frappe.io/erpnext/v13/user/manual/en/quality-management/non-conformance) · [AminiTech ISO 9001 QMS](https://apps.odoo.com/apps/modules/14.0/aminitech_qms)
- Standards: [NSF on ISO 9001:2026](https://www.nsf.org/knowledge-library/iso-90012026-published-on-september-16-2026-what-quality-leaders-need-to-know) · [LRQA on ISO 9001:2026](https://www.lrqa.com/en-gb/latest-news/iso-9001-revision-update-publication-date-confirmed/) · [ANSI on ISO/FDIS 9001:2026](https://blog.ansi.org/ansi/iso-fdis-9001-2026-qms-revision-updates/) · [API Q1 10th edition transition notice](https://API.org/-/media/Files/Certification/Monogram-APIQR/0_API-Monogram-APIQR/Advisories-Updates/Updates/API_Specification_Q1_10th_Edition_Transition_Notification_20230918.pdf) · [API Q1 vs ISO 9001 fact sheet](https://www.energytomorrow.org/-/media/Files/misc/gis-fact-sheets/API-Q1-ISO-9001-Factsheet-2024-50.pdf) · [World Oil on API Q1 10th edition](https://worldoil.com/news/2024/2/1/api-specification-q1-the-significance-of-the-new-10th-edition) · [Techstreet API Q1](https://www.techstreet.com/api/products/1857602) · [21 CFR Part 11 on eCFR](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11)
- Quality ERP's own status: the project readme in the ERP repository, as of the merge of pull request 10.
