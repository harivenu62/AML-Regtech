# AML Europe RegTech

A compliance management platform focused on EU AMLR 2027 readiness and ongoing AML/CFT compliance.

## Repository

This repository (`harivenu62/AML-Regtech`) is the sole development repository. The application is independent of the previous AML Europe informational website.

## Current scaffold

- React + TypeScript + Vite frontend
- Responsive enterprise compliance dashboard shell
- Initial navigation for regulatory intelligence, obligations, country compliance, assessments, remediation, evidence, audit and reporting
- Regulatory validation notice and AMLR 2027 readiness context

## Run locally

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

## Planned implementation sequence

1. Authentication, organisation workspace and onboarding
2. EU country and regulatory obligations data model with source/validation metadata
3. Applicability engine and assessment workflows
4. Compliance scoring, evidence and remediation
5. Risk assessment, regulatory change, audit and policy modules
6. AI assistant with retrieval from verified sources, reports and security testing

## Regulatory integrity

Do not invent legal obligations, article references or monitoring activity. Regulatory content must include authoritative sources and validation status. Unverified items must be labelled **Pending Regulatory Validation**. Compliance scores are management tools, not legal certification.

## Legal reference

Regulation (EU) 2024/1624 is generally applicable from 10 July 2027, subject to applicable exceptions and transitional provisions. Verify requirements against official sources including EUR-Lex and AMLA before production use.
