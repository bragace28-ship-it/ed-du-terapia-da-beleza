/* ED & DU — núcleo puro da assistente DO CLIENTE (sem banco, sem rede).
   Pedido do Carlos (14/12/2026): o Assistente da equipe não aparece no
   app do cliente; em vez disso, uma assistente só do cliente, para
   ajudar no agendamento e nas dúvidas dela. Contexto restrito: serviços
   e preços do cadastro real, profissionais, os PRÓPRIOS agendamentos e
   pontos da cliente logada e informações públicas do salão. Nunca dado
   interno (financeiro, comandas de outras, anamnese alheia). Preço,
   duração e horário só do contexto — sem registro, admite e oferece o
   WhatsApp do salão. Testável em scripts/smoke-ajustes.mjs. */

export const SALON_WHATSAPP = '(11) 99210-2905';

export function clientAssistantPrompt() {
  return 'Você é a assistente do cliente do salão ED & DU | Terapia da Beleza (Vila Romana, São Paulo). '
    + 'Responda em português, linguagem simples, acolhedora e curta. '
    + 'Ajude a cliente a agendar (botão "Agendar atendimento" no app), escolher serviço, entender preços, durações, pontos de fidelidade e os próprios agendamentos. '
    + 'Use SÓ os dados do contexto para preços, durações, nomes e datas; nunca invente preço, duração, horário livre nem promoção. '
    + 'Você NÃO agenda nem cancela de verdade: oriente a usar o botão Agendar no app ou falar no WhatsApp do salão ' + SALON_WHATSAPP + '. '
    + 'Se não souber ou o dado não estiver no contexto, diga que não tem essa informação aqui e ofereça o WhatsApp do salão ' + SALON_WHATSAPP + '. '
    + 'Nunca fale de financeiro do salão, de outras clientes, de anamnese ou de dados internos; se perguntarem, diga com gentileza que isso é com a equipe no WhatsApp.';
}

const money = v => 'R$ ' + (Number(v) || 0).toFixed(2).replace('.', ',');
const clean = v => String(v ?? '').trim();

// data: { clientName, points, services:[{name,price,duration_minutes}],
// professionals:[{name}], appointments:[{starts_at,services,professional,status}] }
// Só dados da própria cliente + cadastro público de serviços.
export function formatClientContext(data) {
  const lines = ['Salão ED & DU | Terapia da Beleza — Vila Romana, São Paulo. WhatsApp do salão: ' + SALON_WHATSAPP + '.'];
  lines.push('Regra de fidelidade: 1.000 pontos = R$ 100,00 de desconto.');
  if (data.clientName) lines.push('Cliente logada: ' + clean(data.clientName) + '.');
  if (typeof data.points === 'number') lines.push('Pontos de fidelidade da cliente: ' + data.points + ' de 1.000.');
  const services = (data.services || []).filter(s => s && clean(s.name));
  if (services.length) {
    lines.push('SERVIÇOS DO SALÃO (cadastro real — preço e duração só daqui):');
    for (const s of services.slice(0, 30)) {
      const price = Number(s.price) > 0 ? money(s.price) : 'preço a confirmar com o salão';
      const dur = Number(s.duration_minutes) > 0 ? ' · ' + Number(s.duration_minutes) + ' min' : '';
      lines.push('- ' + clean(s.name) + ' · ' + price + dur);
    }
  } else {
    lines.push('SERVIÇOS: nenhum serviço cadastrado disponível aqui — não invente preço nem duração; ofereça o WhatsApp do salão.');
  }
  const pros = (data.professionals || []).map(p => clean(p && p.name)).filter(Boolean);
  if (pros.length) lines.push('Profissionais: ' + pros.join(', ') + '.');
  const appts = (data.appointments || []).filter(a => a && a.starts_at);
  if (appts.length) {
    lines.push('PRÓXIMOS AGENDAMENTOS DA CLIENTE:');
    for (const a of appts.slice(0, 10)) {
      const when = String(a.starts_at).slice(0, 16).replace('T', ' ');
      lines.push('- ' + when + ' · ' + (clean(a.services) || 'atendimento') + ' · ' + (clean(a.professional) || 'profissional a confirmar') + ' · ' + (clean(a.status) || ''));
    }
  } else {
    lines.push('PRÓXIMOS AGENDAMENTOS DA CLIENTE: nenhum agendamento futuro registrado.');
  }
  lines.push('Como agendar: botão "Agendar atendimento" na tela inicial do app, escolhendo serviço, profissional, dia e horário. Para remarcar ou cancelar, falar no WhatsApp do salão.');
  return lines.join('\n');
}
