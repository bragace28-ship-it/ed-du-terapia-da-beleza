#!/usr/bin/env node
/**
 * ED & DU V46 — audited appointment orphan backfill.
 *
 * Dry-run is the default. Applying requires BOTH --apply and a reviewed
 * --map-file JSON that explicitly maps every orphan appointment ID.
 * Never guesses a client or professional from a single remaining row.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { neon } from '@neondatabase/serverless';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const mapArg = args.find((value) => value.startsWith('--map-file='));
const mapPath = mapArg ? mapArg.slice('--map-file='.length) : null;

function fail(message) {
  console.error('[backfill-appointments] ERROR:', message);
  process.exitCode = 1;
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
}

async function main() {
  const connectionString = process.env.QA_DATABASE_URL;
  if (!connectionString) {
    fail('QA_DATABASE_URL is required. DATABASE_URL/NEON_DATABASE_URL are deliberately not accepted.');
    return;
  }

  const databaseUrl = new URL(connectionString);
  if (!databaseUrl.hostname.endsWith('.neon.tech') || /ep-sweet-meadow|production/i.test(databaseUrl.hostname)) {
    fail('Refusing to run: QA_DATABASE_URL does not identify a non-production Neon endpoint.');
    return;
  }

  const expectedBranchId = process.env.QA_BRANCH_ID || 'br-square-term-b4stibgs';
  if (!/^br-[a-z0-9-]+$/i.test(expectedBranchId)) {
    fail('QA_BRANCH_ID must be a Neon branch ID.');
    return;
  }

  const sql = neon(connectionString);
  const branchRows = await sql.query(
    "SELECT current_setting('neon.branch_id', true) AS branch_id",
    []
  );
  const actualBranchId = String(branchRows[0]?.branch_id || '');
  if (actualBranchId !== expectedBranchId) {
    fail('Refusing to run: connected Neon branch is ' + (actualBranchId || '(unknown)') +
      ', expected QA branch ' + expectedBranchId + '.');
    return;
  }
  console.log('[backfill-appointments] Connected to verified QA branch:', actualBranchId);
  const orphans = await sql.query(
    "SELECT a.id, a.client_id, a.professional_id, a.starts_at, a.ends_at, a.status, a.notes, a.created_by, a.created_at " +
    "FROM public.appointments a " +
    "WHERE a.client_id IS NULL OR a.professional_id IS NULL " +
    "ORDER BY a.created_at, a.id",
    []
  );

  if (!orphans.length) {
    console.log('[backfill-appointments] No orphan appointments found. Idempotent no-op.');
    return;
  }

  const proposals = [];
  for (const appointment of orphans) {
    const services = await sql.query(
      "SELECT s.id AS service_id, s.name AS service_name " +
      "FROM public.appointment_services aps " +
      "JOIN public.services s ON s.id = aps.service_id " +
      "WHERE aps.appointment_id = $1 ORDER BY s.name",
      [appointment.id]
    );
    const clientMatches = await sql.query(
      "SELECT c.id, c.name, c.phone, c.email, " +
      "CASE WHEN NULLIF($1, '') IS NOT NULL AND position(lower(c.name) in lower($1)) > 0 THEN 'name_in_notes' " +
      "WHEN NULLIF($1, '') IS NOT NULL AND c.phone IS NOT NULL AND position(regexp_replace(c.phone, '\\\\D', '', 'g') in regexp_replace($1, '\\\\D', '', 'g')) > 0 THEN 'phone_in_notes' " +
      "WHEN NULLIF($1, '') IS NOT NULL AND c.email IS NOT NULL AND position(lower(c.email) in lower($1)) > 0 THEN 'email_in_notes' END AS match_reason " +
      "FROM public.clients c WHERE c.active = true AND NULLIF($1, '') IS NOT NULL " +
      "AND (position(lower(c.name) in lower($1)) > 0 " +
      "OR (c.phone IS NOT NULL AND position(regexp_replace(c.phone, '\\\\D', '', 'g') in regexp_replace($1, '\\\\D', '', 'g')) > 0) " +
      "OR (c.email IS NOT NULL AND position(lower(c.email) in lower($1)) > 0)) ORDER BY c.name",
      [appointment.notes || '']
    );
    const professionalMatches = await sql.query(
      "SELECT DISTINCT p.id, p.name, p.phone, p.email, p.specialty, " +
      "CASE WHEN EXISTS (SELECT 1 FROM public.professional_services ps " +
      "JOIN public.appointment_services aps ON aps.service_id = ps.service_id " +
      "WHERE aps.appointment_id = $1 AND ps.professional_id = p.id) THEN 'service_assignment' " +
      "ELSE 'name_or_specialty_in_notes' END AS match_reason " +
      "FROM public.professionals p WHERE p.active = true AND (" +
      "EXISTS (SELECT 1 FROM public.professional_services ps " +
      "JOIN public.appointment_services aps ON aps.service_id = ps.service_id " +
      "WHERE aps.appointment_id = $1 AND ps.professional_id = p.id) " +
      "OR (NULLIF($2, '') IS NOT NULL AND (position(lower(p.name) in lower($2)) > 0 " +
      "OR (p.specialty IS NOT NULL AND position(lower(p.specialty) in lower($2)) > 0) " +
      "OR (p.phone IS NOT NULL AND position(regexp_replace(p.phone, '\\\\D', '', 'g') in regexp_replace($2, '\\\\D', '', 'g')) > 0)))) " +
      "ORDER BY p.name",
      [appointment.id, appointment.notes || '']
    );

    const allClients = clientMatches.length ? clientMatches : await sql.query(
      "SELECT id, name, phone, email, 'only_active_record_unverified' AS match_reason " +
      "FROM public.clients WHERE active = true ORDER BY name",
      []
    );
    const allProfessionals = professionalMatches.length ? professionalMatches : await sql.query(
      "SELECT id, name, phone, email, specialty, 'unverified_no_service_or_note_match' AS match_reason " +
      "FROM public.professionals WHERE active = true ORDER BY name",
      []
    );

    proposals.push({
      appointment_id: appointment.id,
      period: { starts_at: appointment.starts_at, ends_at: appointment.ends_at },
      services,
      current_links: { client_id: appointment.client_id, professional_id: appointment.professional_id },
      proposed_clients: allClients,
      proposed_professionals: allProfessionals,
      decision: clientMatches.length === 1 && professionalMatches.length === 1
        ? 'unique_heuristic_candidates_require_manual_confirmation'
        : 'ambiguous_or_insufficient_evidence_require_manual_confirmation'
    });
  }

  console.log('[backfill-appointments] Proposals (no data changed):');
  console.log(JSON.stringify(proposals, null, 2));

  if (!apply) {
    console.log('[backfill-appointments] Dry-run only. No UPDATE or audit insert was executed.');
    return;
  }
  if (!mapPath) {
    fail('--apply requires --map-file=<reviewed-json-file> with explicit client_id and professional_id for every appointment.');
    return;
  }

  const mapping = JSON.parse(await readFile(resolve(mapPath), 'utf8'));
  const missingMappings = orphans.filter((row) => {
    const value = mapping[row.id];
    return !value || !isUuid(value.client_id) || !isUuid(value.professional_id);
  });
  if (missingMappings.length) {
    fail('Mapping must contain valid client_id and professional_id for every orphan. Missing/invalid: ' +
      missingMappings.map((row) => row.id).join(', '));
    return;
  }

  for (const appointment of orphans) {
    const selected = mapping[appointment.id];
    const validClient = await sql.query(
      'SELECT id FROM public.clients WHERE id = $1 AND active = true LIMIT 1',
      [selected.client_id]
    );
    const validProfessional = await sql.query(
      'SELECT id FROM public.professionals WHERE id = $1 AND active = true LIMIT 1',
      [selected.professional_id]
    );
    if (!validClient.length || !validProfessional.length) {
      fail('Inactive or unknown client/professional mapping for appointment ' + appointment.id);
      return;
    }
  }

  const applied = [];
  for (const appointment of orphans) {
    const selected = mapping[appointment.id];
    const result = await sql.query(
      'WITH previous AS MATERIALIZED (' +
      ' SELECT to_jsonb(a) AS old_data FROM public.appointments a WHERE a.id = $1 FOR UPDATE' +
      ' ), changed AS (' +
      ' UPDATE public.appointments a SET client_id = $2, professional_id = $3, updated_at = now()' +
      ' WHERE a.id = $1 AND (a.client_id IS NULL OR a.professional_id IS NULL)' +
      ' RETURNING a.*' +
      ' ), logged AS (' +
      " INSERT INTO public.audit_logs(action, entity_type, entity_id, old_data, new_data) " +
      " SELECT 'backfill_appointments_orphan', 'appointments', changed.id, previous.old_data, to_jsonb(changed) " +
      ' FROM changed CROSS JOIN previous RETURNING entity_id' +
      ' ) SELECT changed.id, changed.client_id, changed.professional_id, logged.entity_id AS audited_id' +
      ' FROM changed JOIN logged ON logged.entity_id = changed.id',
      [appointment.id, selected.client_id, selected.professional_id]
    );
    if (result.length !== 1 || result[0].audited_id !== appointment.id) {
      fail('Update/audit did not complete exactly once for appointment ' + appointment.id);
      return;
    }
    applied.push(result[0]);
  }

  const remaining = await sql.query(
    'SELECT count(*)::int AS count FROM public.appointments WHERE client_id IS NULL OR professional_id IS NULL',
    []
  );
  const audit = await sql.query(
    "SELECT count(*)::int AS count FROM public.audit_logs WHERE action = 'backfill_appointments_orphan' AND entity_type = 'appointments' AND entity_id = ANY($1::uuid[])",
    [orphans.map((row) => row.id)]
  );
  console.log(JSON.stringify({ applied, remaining_orphans: remaining[0]?.count, audit_rows: audit[0]?.count }, null, 2));
  if (remaining[0]?.count !== 0 || audit[0]?.count !== orphans.length) {
    fail('Post-backfill verification failed. Do not mark the phase approved.');
    return;
  }
  console.log('[backfill-appointments] Backfill and audit verification passed.');
}

main().catch((error) => fail(error?.stack || error?.message || String(error)));
