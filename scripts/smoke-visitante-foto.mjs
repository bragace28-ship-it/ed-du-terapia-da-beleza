// Smoke test da frente 7 — foto de referência no agendamento do visitante.
// Uso: node scripts/smoke-visitante-foto.mjs (depois de node scripts/build.mjs)
// Verifica: parser do marcador em appointments.notes, campos do agendamento
// no artefato construído e bloco de referência na visão do profissional.
// Não toca em Neon, Drive ou gateway.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import vm from 'node:vm';

const root = process.cwd();
const built = await readFile(resolve(root, 'dist/index.html'), 'utf8');
const refSrc = await readFile(resolve(root, 'master/runtime-visitor-reference.js'), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok) => {
  if (ok) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('  FALHOU  ' + label); }
};

// ---------- Parser do marcador (função pura, testada em VM) ----------
const sandbox = {
  window: {}, console,
  document: { getElementById: () => null, head: { appendChild() {} }, createElement: () => ({}) },
  fetch: async () => { throw new Error('sem rede no smoke'); },
  FileReader: function () {}, Image: function () {}
};
vm.createContext(sandbox);
vm.runInContext(refSrc, sandbox);
const parse = sandbox.window.edduParseAppointmentReference;
const hasRef = sandbox.window.edduAppointmentHasReference;
check('Referência: parser exposto', typeof parse === 'function');
check('Referência: runtime pronto', sandbox.window.EDDU_VISITOR_REFERENCE_RUNTIME_READY === true);

const withPhoto = parse('Quero corte + mechas como na foto, pontas mais claras.\n[foto-ref:drive:1AbC2dEfGhIjKlMnOp]');
check('Referência: descrição separada do marcador', withPhoto.description === 'Quero corte + mechas como na foto, pontas mais claras.');
check('Referência: foto extraída do marcador', withPhoto.photoRef === 'drive:1AbC2dEfGhIjKlMnOp');
check('Referência: sem pendência quando há foto', withPhoto.photoPending === false);
check('Referência: hasReference com foto', hasRef({ notes: 'texto\n[foto-ref:drive:abc1234567]' }) === true);

const pending = parse('Mechas loiras, raiz esfumada.\n[foto-pendente]');
check('Referência: foto pendente reconhecida', pending.photoPending === true && pending.photoRef === null);
check('Referência: descrição preservada com pendência', pending.description === 'Mechas loiras, raiz esfumada.');

const plain = parse('Só um corte simples, sem foto.');
check('Referência: nota sem marcador não vira foto', plain.photoRef === null && plain.photoPending === false && plain.description === 'Só um corte simples, sem foto.');
check('Referência: hasReference falso sem marcador nem descrição', hasRef({ notes: '' }) === false);
check('Referência: hasReference com só descrição', hasRef({ notes: 'Quero repicar as pontas.' }) === true);
check('Referência: marcador fora do formato não é aceito', parse('[foto-ref:https://exemplo.com/foto.jpg]').photoRef === null);

// ---------- Artefato construído ----------
check('Agendamento: runtime no artefato', built.includes('EDDU_VISITOR_REFERENCE_RUNTIME_READY'));
check('Agendamento: campo de foto de referência', built.includes('bookingRefPhoto') && built.includes('Foto de referência'));
check('Agendamento: campo de descrição', built.includes('bookingRefDesc') && built.includes('Descreva o que você quer'));
check('Agendamento: data e horário reais', built.includes('bookingDate') && built.includes('bookingTime'));
const activeBookingStart = built.lastIndexOf('views.booking=');
const activeBookingView = activeBookingStart >= 0 ? built.slice(activeBookingStart, activeBookingStart + 5000) : '';
check('Agendamento: sem o horário fixo falso', activeBookingView.length > 0 && !activeBookingView.includes('Amanhã · 10:00'));
// Correção dez/2026 — a seção de foto estava só na definição sombreada; tem que estar na ativa.
const activeBookingEnd = built.indexOf('views.bookingConfirmed=', activeBookingStart);
const activeBookingFull = activeBookingStart >= 0 && activeBookingEnd > activeBookingStart ? built.slice(activeBookingStart, activeBookingEnd) : '';
check('Agendamento: foto de referência NA TELA ATIVA', activeBookingFull.includes('bookingRefPhoto') && activeBookingFull.includes('Foto de referência') && activeBookingFull.includes('bookingRefDesc') && activeBookingFull.includes('Descreva o que você quer'));
check('Agendamento: tela ativa confirma pelo confirmBooking', activeBookingFull.includes('confirmBooking()'));
check('Agendamento: data mínima é hoje na tela ativa', activeBookingFull.includes('min="${minDate}"'));
check('Agendamento: data passada rejeitada com mensagem clara', built.includes('Escolha uma data a partir de hoje.'));
check('Agendamento: confirmBooking lê data/hora da tela ativa', built.includes("getElementById('v26date')") && built.includes("getElementById('v26time')"));
check('Agendamento: data fica em ISO para a confirmação', built.includes('state.booking.date=date;state.booking.time=time;'));
check('Agendamento: cria appointment real no Neon', built.includes("insert('appointments'") && built.includes("status:'requested'"));
check('Agendamento: exige conta de cliente', built.includes('Entre com a sua conta de cliente para agendar.'));
check('Profissional: bloco de referência na edição', built.includes('edduAgendaReferenceHtml') && built.includes('Referência do cliente'));
check('Profissional: selo 📷 na lista do dia', built.includes('📷 referência'));
check('Profissional: foto pendente com estado honesto', built.includes('Foto de referência pendente'));

console.log(`\nSMOKE VISITANTE FOTO: ${pass} ok, ${fail} falhou`);
if (fail > 0) process.exit(1);
