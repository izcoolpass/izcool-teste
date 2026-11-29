// Seeds the TEST environment with one login per role so every area can be exercised by hand.
// Passwords are random on every run and printed ONCE (V06: no fixed demo passwords anywhere).
// Also prints one printed-style activation code for /ativar.
//
// Safety (AGENTS.md): only local databases or projects listed in ALLOWED_TEST_PROJECT_REFS. There is
// no production switch at all.
//
// Usage: node --env-file=.env.local scripts/seed-test.mjs
import { fixtures, openTestTarget, randomCode, randomCpf } from "./lib/test-target.mjs";

const target = openTestTarget();
const { sql, label } = target;
const { account, school, card, role, digest, encrypt } = fixtures(target);

try {
  const [network] = await sql`insert into app.networks (name, slug) values ('Rede Demo', 'rede-demo')
    on conflict (slug) do update set name = excluded.name returning id`;
  const schoolA = await school("escola-demo-a", "Colégio Demo A", "DEMOA", network.id);
  const schoolB = await school("escola-demo-b", "Colégio Demo B", "DEMOB", network.id);
  let [partner] = await sql`select id from app.partners where trade_name = 'Loja Demo'`;
  partner ??= (await sql`insert into app.partners (trade_name, category_id, status, avg_ticket) values ('Loja Demo', 'alimentacao', 'active', 45) returning id`)[0];
  await sql`insert into app.partnerships (school_id, partner_id, status) values (${schoolA}, ${partner.id}, 'active') on conflict do nothing`;
  // D144: school A lets holders ask for dependents (the e2e "Aprovar dependente" flow uses its 2 free slots).
  await sql`update app.school_settings set dependents_enabled = true where school_id = ${schoolA}`;

  const logins = [];
  const superAdmin = await account("seed-admin@unipass.test", "Ana Administradora");
  await role(superAdmin.id, "super_admin");
  logins.push(["Super admin", superAdmin]);

  const networkAdmin = await account("seed-rede@unipass.test", "Rui da Rede");
  await role(networkAdmin.id, "network_admin", { networkId: network.id });
  logins.push(["Rede", networkAdmin]);

  const coordinator = await account("seed-coordenacao@unipass.test", "Carla Coordenadora");
  await role(coordinator.id, "school_admin", { schoolId: schoolA });
  logins.push(["Coordenação (A)", coordinator]);

  const staff = await account("seed-secretaria@unipass.test", "Sérgio Secretário");
  await role(staff.id, "school_staff", { schoolId: schoolA });
  logins.push(["Secretaria (A)", staff]);

  const owner = await account("seed-loja@unipass.test", "Lúcia Lojista");
  await role(owner.id, "partner_owner", { partnerId: partner.id });
  logins.push(["Loja parceira", owner]);

  const student = await account("seed-aluno@unipass.test", "Bruno Aluno");
  await card(schoolA, student.id, "Bruno Aluno");
  logins.push(["Aluno (A)", student]);

  // Asks for dependents in the e2e run; kept apart from "Bruno Aluno", whose single-card screens other specs check.
  const holder = await account("seed-titular@unipass.test", "Tiago Titular");
  await card(schoolA, holder.id, "Tiago Titular");
  logins.push(["Titular com dependentes (A)", holder]);

  const multi = await account("seed-multi@unipass.test", "Marina Dois Perfis");
  await card(schoolA, multi.id, "Marina Dois Perfis");
  await role(multi.id, "school_staff", { schoolId: schoolB });
  logins.push(["Aluna (A) + Secretaria (B)", multi]);

  // A member without account, with a fresh printed code (for /ativar with your own email).
  await sql`delete from app.members where school_id = ${schoolA} and full_name = 'Pedro Para Ativar' and account_id is null`;
  const cpf = randomCpf();
  const code = randomCode();
  const [pending] = await sql`insert into app.members (school_id, kind, full_name, cpf_digest, cpf_ciphertext, birth_date, valid_until)
    values (${schoolA}, 'student', 'Pedro Para Ativar', ${digest(cpf, "cpf")}, ${encrypt(cpf, "members.cpf")}, '2006-03-14', '2027-12-31') returning id`;
  await sql`insert into app.activation_codes (member_id, school_id, code_digest) values (${pending.id}, ${schoolA}, ${digest(code, "activation_code")})`;

  console.log(`\nTest environment seeded (${label}). Passwords change on every run — copy them now.\n`);
  for (const [label, l] of logins) console.log(`  ${label.padEnd(28)} ${l.email.padEnd(32)} ${l.password}`);
  console.log(`\n  /ativar → código ${code.slice(0, 4)}-${code.slice(4)} · CPF ${cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")} · nascimento 14/03/2006`);
  console.log("  (use your own email on /ativar: the confirmation link is sent there)\n");
} finally {
  await sql.end({ timeout: 5 });
}
