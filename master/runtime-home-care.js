/* ED & DU — Guia home care no app + termo de responsabilidade (15/12/2026).
   Runtime aditivo sobre o master travado (index.html não muda).
   Padrão dos guias da Natália e da Cármen, agora dentro do app:
   ficha da cliente → Documentos → Gerar guia home care / Termo.
   O documento gerado é gravado no Neon em public.terms (payload jsonb,
   kind='home_care_guide' | 'responsibility_term') — sem tabela nova e
   sem DDL — e aparece na área de documentos da cliente (conta vinculada
   lê pelo /api/client/dashboard; pré-visualização do salão lê do sync).
   Envio: WhatsApp da cliente (resumo + itens) e área do app.
   Catálogo e regras são o conteúdo real do Carlos; imagem/link só onde
   há fonte real localizada na internet — sem fonte, campo vazio, nunca
   URL inventada. */
(function () {
  'use strict';
  window.EDDU_HOME_CARE_RUNTIME_READY = true;

  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  };
  var say = function (t) { if (typeof window.toast === 'function') window.toast(t); };
  var firstName = function (n) { return String(n || '').trim().split(/\s+/)[0] || ''; };

  /* ================= catálogo padrão do Carlos =================
     shampoo: SÓ infantil, nunca outro. Bebê é o mais seguro (fórmula
     extremamente suave); criança já é mais adstringente, com detergentes
     mais pesados. Livre de tóxicos (ftalatos, petrolato), detergente
     suave que não danifica o fio. Outras marcas infantis entram só com
     a mesma ressalva. */
  var SHAMPOO_RULE = 'Shampoo só infantil, nunca outro. O de bebê é o mais seguro: fórmula extremamente suave. O de criança já é mais adstringente, com detergentes mais pesados. Livre de tóxicos como ftalatos e petrolato, com detergente suave que não danifica o fio.';
  var CATALOG = [
    { id: 'shampoo-johnson-amarelinho', category: 'Shampoo (só infantil)', name: "Johnson's Baby amarelinho — glicerina", detail: 'O clássico de glicerina, embalagem amarela. É a primeira escolha do salão.', how: 'Lave só quando precisar (veja a regra da lavagem). Pouca quantidade, massageie o couro cabeludo com as pontas dos dedos e enxágue bem.', warning: SHAMPOO_RULE, image: null, link: null, standard: true },
    { id: 'shampoo-johnson-azulzinho', category: 'Shampoo (só infantil)', name: "Johnson's Baby azulzinho", detail: 'Versão azul da linha infantil Johnson\'s.', how: 'Mesmo uso do amarelinho: pouca quantidade, só quando for lavar, enxágue completo.', warning: SHAMPOO_RULE, image: null, link: null, standard: true },
    { id: 'shampoo-johnson-rosinha', category: 'Shampoo (só infantil)', name: "Johnson's Baby rosinha — óleo de argan (Gotas de Brilho)", detail: 'Embalagem rosa, com óleo de argan.', how: 'Mesmo uso dos outros infantis: pouca quantidade, só quando for lavar, enxágue completo.', warning: SHAMPOO_RULE, image: null, link: 'https://www.farmaciasnissei.com.br/shampoo-infantil-johnsons-baby-gotas-de-brilho-400ml', standard: false },
    { id: 'shampoo-infantil-outra-marca', category: 'Shampoo (só infantil)', name: 'Outra marca de shampoo infantil (bebê)', detail: 'Só se for infantil de bebê, fórmula extremamente suave.', how: 'Confira no rótulo: infantil de bebê, sem ftalatos e sem petrolato. Na dúvida, mande foto do rótulo para o salão antes de usar.', warning: SHAMPOO_RULE + ' Shampoo de adulto, antirresíduo ou de tratamento fora do guia: não usar.', image: null, link: null, standard: false },
    { id: 'condicionador-elseve', category: 'Condicionador', name: "Condicionador Elseve L'Oréal", detail: 'Condicionador da linha Elseve.', how: 'Depois da lavagem, do comprimento às pontas (nunca na raiz). Desembarace com os dedos ou pente largo e enxágue. Condicionador sempre depois de lavar.', warning: '', image: null, link: null, standard: true },
    { id: 'leavein-novex-blindagem', category: 'Leave-in / finalização', name: 'Leave-in Blindagem Novex — embalagem preta (bisnaga ou spray)', detail: 'Leave-in impermeabilizante Novex Salon Blindagem, embalagem preta. Tem em bisnaga e em spray.', how: 'Com o cabelo limpo e úmido, aplique do comprimento às pontas, sem enxaguar, e finalize. É também a proteção antes de qualquer calor.', warning: 'Calor só com proteção térmica, nunca sem.', image: 'https://embelleze.com/cdn/shop/files/07748-1_6d029b88-5133-49e6-8ec1-e5d796b86d19.jpg?v=1759518429&width=1400', link: 'https://embelleze.com/products/leave-in-impermeabilizante-novex-salon-blindagem-200g', standard: true },
    { id: 'leavein-lowell-liso-magico', category: 'Leave-in / finalização', name: 'Leave-in Lowell Liso Mágico (fluido termoativado)', detail: 'Fluido termoativado da linha Liso Mágico Lowell.', how: 'Borrife no cabelo limpo e úmido, do comprimento às pontas, e finalize com escova. Proteção térmica antes do secador/chapinha.', warning: 'Calor só com proteção térmica, nunca sem.', image: null, link: 'https://www.drogaraia.com.br/lowell-liso-magico-fluido-termoativado-200ml-880374.html', standard: false },
    { id: 'mascara-lowell-liso-magico', category: 'Hidratação', name: 'Máscara de hidratação Lowell Liso Mágico', detail: 'Máscara hidratante da linha Liso Mágico Lowell (240 g).', how: 'Depois de lavar, aplique do comprimento às pontas, deixe agir de 3 a 5 minutos e enxágue. Depois, condicionador.', warning: '', image: 'https://ikesaki.vteximg.com.br/arquivos/ids/349881/Mascara-Capilar-Lowell-Liso-Magico-240g---7898556756297---img01.jpg?v=638719359779530000', link: 'https://www.ikesaki.com.br/mascara-capilar-lowell-liso-magico-240g/p', standard: true },
    { id: 'oleo-argan-inoar', category: 'Óleo', name: 'Óleo de argan Inoar', detail: 'Óleo de tratamento Argan Oil System Inoar.', how: 'Poucas gotas na palma da mão, espalhe do comprimento às pontas, antes ou depois de finalizar. Não exagere: fio pesado não é fio tratado.', warning: '', image: 'https://inoar.com/wp-content/uploads/2018/04/Oleo-60_site-institucional.webp', link: 'https://inoar.com/produto/argan-oil/?lang=en', standard: true },
    { id: 'touca-cetim-fronha-seda', category: 'Dormir sem fricção', name: 'Touca de cetim ou fronha de seda', detail: 'Para dormir sem atrito do fio com o travesseiro.', how: 'Durma com touca de cetim ou troque a fronha por uma de seda. A fricção do tecido comum dilata a cutícula e desgasta o fio noite após noite.', warning: 'Evitar fricção: ela dilata a cutícula do fio.', image: null, link: null, standard: true },
    { id: 'oleo-abacate-mar-piscina', category: 'Mar e piscina', name: 'Óleo de abacate 100% (mar e piscina)', detail: 'Óleo vegetal puro, 100%. Existe creme para mar/piscina, mas o salão prefere o óleo puro.', how: 'Veja o ritual completo na seção Mar e piscina deste guia.', warning: 'Cabelo colorido ou loiro: NÃO usar óleo de abacate, pode alterar a cor. Cabelo normal (sem cor) pode.', image: null, link: null, standard: false },
    { id: 'oleo-semente-uva-mar-piscina', category: 'Mar e piscina', name: 'Óleo de semente de uva 100% (mar e piscina)', detail: 'Óleo vegetal puro, 100%. Existe creme para mar/piscina, mas o salão prefere o óleo puro.', how: 'Veja o ritual completo na seção Mar e piscina deste guia.', warning: '', image: null, link: null, standard: false },
    { id: 'oleo-argan-puro-grande', category: 'Mar e piscina', name: 'Óleo de argan puro, embalagem grande (loiro no mar/piscina)', detail: 'Para cabelo loiro ou colorido: argan puro em embalagem grande, porque usa bastante.', how: 'Veja o ritual completo na seção Mar e piscina deste guia.', warning: 'Loiro/colorido não usa óleo de abacate (altera a cor): é o argan puro.', image: null, link: null, standard: false }
  ];

  /* ================= regras do guia (seções) ================= */
  var SECTIONS = [
    { id: 'lavagem', title: 'Lavagem: menos é mais', standard: true, body: 'Evite lavar com frequência. Na terapia, o ideal é lavar só na próxima sessão: se a sessão foi terça, a próxima lavagem é na terça seguinte, no salão — é assim que o resultado fica melhor e dura. Pular sessões ou lavar antes faz o resultado não ser o mesmo, não ser 100%. Isso é consciência do tratamento: o cuidado em casa faz parte do resultado.' },
    { id: 'calor', title: 'Calor controlado, sempre com proteção', standard: true, body: 'Secador e chapinha só com proteção térmica aplicada antes — nunca sem. Calor sem proteção queima a cutícula e desfaz o tratamento. Use a temperatura mais baixa que resolve e não repita a chapinha na mesma mecha várias vezes.' },
    { id: 'dormir', title: 'Dormir sem fricção', standard: true, body: 'Durma com touca de cetim ou fronha de seda. O atrito do fio com o tecido comum do travesseiro é fricção, e a fricção dilata a cutícula, deixando o fio áspero, com frizz e quebradiço.' },
    { id: 'mar-piscina', title: 'Mar e piscina: o ritual do óleo', standard: true, body: 'Existe creme para mar e piscina, mas o salão prefere óleo vegetal 100%: abacate ou semente de uva. Atenção à cor: óleo de abacate NÃO vai em cabelo colorido ou loiro, porque pode alterar a cor — cabelo normal, sem cor, pode. Loiro e colorido usam óleo de argan puro, de embalagem grande. Ritual: antes de entrar, molhe o cabelo com água limpa, aplique o óleo em volume generoso, penteie para espalhar e aproveite. Ao sair, lave, faça hidratação, passe condicionador, enxágue e finalize como de costume.' },
    { id: 'terapia', title: 'A terapia é montada para o seu fio, sessão a sessão', standard: true, body: 'Cada sessão trata a necessidade do fio naquele dia — não é receita pronta. É o profissional que avalia e decide o protocolo de cada sessão; em casa, o seu papel é seguir este guia e não lavar antes da hora.' }
  ];

  /* Necessidades da terapia que o profissional marca para a cliente. */
  var THERAPY_NEEDS = [
    { id: 'resistencia', label: 'Fio sem resistência / quebrando', text: 'Seu fio está sem resistência, quebrando: as sessões vão devolver resistência ao fio antes de qualquer outra coisa.' },
    { id: 'porosidade', label: 'Porosidade', text: 'Seu fio está poroso: as sessões vão corrigir a porosidade para o fio voltar a segurar tratamento e brilho.' },
    { id: 'corte-quimico', label: 'Corte químico', text: 'Há sinal de corte químico: a prioridade é interromper a quebra e estabilizar o fio. Nada de nova química até o profissional liberar.' },
    { id: 'massa-oco', label: 'Sem massa / oco por químicas', text: 'Seu fio perdeu massa e está oco por causa das químicas: as sessões fazem reposição de aminoácidos e proteínas para reconstruir o fio por dentro.' },
    { id: 'transformacao', label: 'Transformação com histórico de químicas / fio fraco', text: 'Você quer transformação, mas o histórico de químicas deixou o fio fraco: primeiro vem um protocolo de recuperação de cerca de 1 mês, até o fio estar apto. Transformar antes da hora é o que causa corte químico.' }
  ];

  function catalogItem(id) { return CATALOG.filter(function (i) { return i.id === id; })[0] || null; }
  function snapshotItem(item) {
    return { id: item.id || '', category: item.category || '', name: item.name || '', detail: item.detail || '', how: item.how || '', warning: item.warning || '', image: item.image || null, link: item.link || null };
  }

  /* Monta o payload do guia (snapshot completo) a partir da seleção. */
  function buildGuidePayload(input) {
    input = input || {};
    var items = [];
    (input.itemIds || []).forEach(function (id) { var it = catalogItem(id); if (it) items.push(snapshotItem(it)); });
    (input.customItems || []).forEach(function (c) {
      if (c && String(c.name || '').trim()) items.push(snapshotItem({ id: 'personalizado', category: c.category || 'Personalizado para você', name: String(c.name).trim(), detail: c.detail || '', how: c.how || '', warning: c.warning || '', image: null, link: null }));
    });
    var sections = SECTIONS.filter(function (s) { return !input.sectionIds || input.sectionIds.indexOf(s.id) >= 0; })
      .map(function (s) { return { id: s.id, title: s.title, body: s.body }; });
    var therapy = THERAPY_NEEDS.filter(function (t) { return (input.therapyIds || []).indexOf(t.id) >= 0; });
    if (therapy.length) {
      sections.push({ id: 'seu-fio', title: 'O que o seu fio precisa agora', body: therapy.map(function (t) { return t.text; }).join('\n\n') });
    }
    return {
      kind: 'home_care_guide', version: 1,
      title: 'Guia home care — ' + firstName(input.clientName),
      client_name: input.clientName || '',
      items: items, sections: sections,
      therapy_needs: therapy.map(function (t) { return t.id; }),
      notes: String(input.notes || '').trim(),
      generated_at: new Date().toISOString()
    };
  }

  function guideWhatsAppText(payload) {
    var lines = ['ED & DU | Terapia da Beleza — Guia home care', '',
      'Olá, ' + firstName(payload.client_name) + '! Seu guia de cuidados em casa está pronto e guardado na área de documentos do seu app. Resumo do que usar:', ''];
    payload.items.forEach(function (i) { lines.push('• ' + i.name); });
    lines.push('', 'Regras de ouro: shampoo só infantil; calor só com proteção térmica, nunca sem; touca de cetim ou fronha de seda para dormir; e, na terapia, lavar só na próxima sessão para o resultado ser 100%.',
      '', 'O guia completo, com o passo a passo de cada item, está em Documentos no seu app. Qualquer dúvida, chama a gente por aqui.');
    return lines.join('\n');
  }

  /* ================= termo de responsabilidade =================
     Transformações em geral: quando o fio está fraco ou há risco
     identificado e a cliente quer fazer mesmo assim, ela assume e
     assina. Texto completo e organizado, com aviso de revisão por
     advogado — nunca garantia jurídica. */
  var LAWYER_NOTICE = 'AVISO DE REVISÃO JURÍDICA: este é um rascunho forte, organizado pelo salão para registrar informação, avaliação, riscos e decisão compartilhada. Ele não é parecer jurídico, não substitui advogado e deve ser revisado por advogado(a) antes de ser usado como documento formal definitivo.';
  function buildTermPayload(input) {
    input = input || {};
    var name = String(input.clientName || '').trim();
    var procedure = String(input.procedure || '').trim();
    var risks = (input.risks || []).map(function (r) { return String(r || '').trim(); }).filter(Boolean);
    var recommendation = String(input.recommendation || '').trim();
    var chemicalHistory = String(input.chemicalHistory || '').trim();
    var allergies = String(input.allergies || '').trim();
    var strandTest = String(input.strandTest || '').trim();
    var sensitivityTest = String(input.sensitivityTest || '').trim();
    var professional = String(input.professionalName || '').trim();
    var lines = [
      'TERMO DE RESPONSABILIDADE E CONSENTIMENTO INFORMADO — PROCESSO QUÍMICO CAPILAR',
      'ED & DU | Terapia da Beleza — R. Aurélia, 608, Vila Romana, São Paulo/SP',
      '',
      'Cliente: ' + name,
      'Procedimento químico solicitado/combinado: ' + procedure,
      'Profissional responsável pela avaliação/execução: ' + (professional || 'a registrar na ficha do atendimento'),
      '',
      LAWYER_NOTICE,
      '',
      '1. OBJETO E CONSENTIMENTO INFORMADO',
      'Este termo registra, antes do início, o procedimento acima, a avaliação do fio, os riscos explicados em linguagem clara e a decisão livre da cliente. Consentimento só vale se for informado: a cliente pode fazer perguntas, pedir tempo para pensar, recusar ou adiar o procedimento sem constrangimento, e receber a alternativa segura indicada pelo profissional. Assinar não obriga a fazer química se, na hora, o fio não estiver apto.',
      'Embasamento: dever de informação e proteção da saúde/segurança da consumidora (Código de Defesa do Consumidor — CDC, Lei nº 8.078/1990, arts. 4º, 6º, I e III, 8º, 9º e 31) e boa-fé nas relações contratuais (Código Civil, arts. 113 e 422).',
      '',
      '2. AVALIAÇÃO PRÉVIA E TESTE DE MECHA',
      'Antes do processo, o profissional avalia resistência, elasticidade, porosidade, massa, quebra, cor, couro cabeludo e histórico do fio. O teste de mecha, quando indicado, é feito em mecha discreta para observar resistência, clareamento/cor e reação do fio; o resultado registrado neste termo é: ' + (strandTest || 'não registrado — registrar antes de iniciar') + '.',
      'Teste de sensibilidade/alergia, quando indicado pelo produto ou pelo histórico: ' + (sensitivityTest || 'não registrado — registrar antes de iniciar') + '. Teste aprovado reduz risco, mas não o elimina nem garante o resultado final, porque o restante do cabelo pode ter histórico e resistência diferentes da mecha testada. Se o teste reprovar, se houver ardência intensa, dor, ferida no couro cabeludo ou sinal de corte químico, o salão deve suspender/adiar o processo e indicar recuperação — mesmo com este termo assinado.',
      '',
      '3. HISTÓRICO QUÍMICO DECLARADO PELA CLIENTE',
      chemicalHistory || 'Não registrado neste termo — perguntar e registrar antes de iniciar (coloração, descoloração, progressiva/selagem/alisamento, relaxamento, henê, guanidina/hidróxido, tintura metálica/progressiva, piscina/mar, calor frequente e datas aproximadas).',
      'A cliente declara que esse histórico é verdadeiro e completo, inclusive químicas feitas em casa ou em outro salão. Químicas incompatíveis entre si (por exemplo, determinados alisamentos/relaxamentos, henê e descoloração) podem causar quebra imediata. Informação omitida, esquecida ou incorreta pode mudar a conduta segura e o resultado; nesse caso, a consequência decorrente da omissão é de responsabilidade da cliente, sem prejuízo do dever do salão de avaliar, testar e interromper ao perceber risco.',
      '',
      '4. ALERGIA, SAÚDE E CONDIÇÕES QUE DEVEM SER INFORMADAS',
      allergies || 'Não registrado neste termo — perguntar e registrar alergias, reações anteriores, gestação/amamentação, medicamentos, doenças/condições do couro cabeludo e sensibilidade a cosméticos antes de iniciar.',
      'A cliente deve informar alergia conhecida a tintura, descolorante, alisante, perfume ou qualquer componente, reação anterior, gestação, uso de medicamentos e feridas/dermatite no couro cabeludo. O salão não faz diagnóstico médico: havendo dúvida de saúde, a orientação é procurar médico/dermatologista antes do processo. Durante o procedimento, ardência leve passageira deve ser comunicada; dor, queimação intensa, inchaço, falta de ar ou mal-estar exigem interrupção imediata e, se necessário, atendimento de saúde.',
      '',
      '5. RISCOS INERENTES AO PROCESSO QUÍMICO',
      'Processo químico altera a estrutura do fio e, mesmo com técnica e produtos adequados, pode causar: quebra e corte químico; emborrachamento/elasticidade excessiva; perda de massa, porosidade, ressecamento e frizz; cor mais clara/escura, mancha, desbotamento ou tom diferente do esperado/foto de referência; necessidade de cortar pontas, corrigir em nova sessão ou fazer protocolo de recuperação; irritação, alergia ou queimadura química no couro cabeludo; e, em casos graves, queda. Resultado idêntico a foto, rede social ou cabelo de outra pessoa não é garantido, porque base, histórico e resistência do fio são individuais.',
      '',
      '6. RISCOS IDENTIFICADOS NESTE CASO E RECOMENDAÇÃO DO PROFISSIONAL',
      risks.length ? risks.map(function (r) { return '- ' + r; }).join('\n') : '- Nenhum risco específico foi registrado pelo profissional neste termo — se houver fio fraco, histórico relevante ou recomendação contrária, registrar aqui antes da assinatura.',
      'Recomendação registrada: ' + (recommendation || 'o profissional explicou os riscos acima e, quando aplicável, a alternativa segura de recuperar o fio antes (protocolo por cerca de 1 mês, até estar apto) ou de fazer processo mais leve/etapado.'),
      '',
      '7. RISCO COMPARTILHADO E DECISÃO DA CLIENTE',
      'Ciente dos riscos inerentes e dos riscos identificados neste caso, a cliente declara que quer realizar o procedimento assim mesmo, por vontade própria, e assume a responsabilidade por essa decisão e pelas consequências previsíveis descritas neste termo, desde que o procedimento seja executado com a técnica, os produtos, o tempo de pausa e os cuidados combinados. É risco compartilhado: a cliente responde pela decisão informada, pela veracidade do histórico/saúde e pelos cuidados pós-processo; o salão responde pela avaliação, pela técnica, pelos produtos e pela condução segura do atendimento.',
      'Este termo NÃO é renúncia genérica de direitos nem exclui responsabilidade do salão por erro técnico, negligência, produto inadequado/vencido, descumprimento do combinado ou dano causado por falha do serviço. Cláusula que afaste direito indisponível da consumidora ou a coloque em desvantagem exagerada é nula (CDC, arts. 14, 20, 25 e 51). Também ficam preservados, quando cabíveis, a facilitação da defesa e a inversão do ônus da prova previstas no CDC, art. 6º, VIII.',
      '',
      '8. COMPROMISSOS DA CLIENTE — CUIDADOS ANTES E DEPOIS',
      'Informar com verdade histórico, alergia e saúde; não omitir química recente; seguir o guia home care entregue; não lavar antes da hora combinada quando houver essa orientação; usar só shampoo/produtos indicados; calor somente com proteção térmica; não fazer outra química, tonalização ou alisamento em casa ou em outro salão sem avisar e aguardar liberação; proteger do mar/piscina conforme o guia; voltar às sessões de recuperação/avaliação combinadas; e comunicar de imediato quebra intensa, ardência persistente, ferida ou queda. Cuidado não seguido pode agravar o dano e será considerado na apuração da causa.',
      '',
      '9. COMPROMISSOS DO SALÃO',
      'Executar com técnica profissional, produtos adequados ao fio e dentro da validade, seguindo instruções do fabricante; monitorar mecha/tempo de pausa; interromper ou ajustar se o fio mostrar sinal de corte químico ou reação; registrar procedimento, produtos/fórmula, testes e intercorrências na ficha; orientar cuidados e retorno; e, havendo reação, interromper, enxaguar/retirar o produto conforme a orientação técnica e orientar atendimento de saúde quando necessário. Sessão extra de correção/recuperação só é cobrada com orçamento prévio e aprovação da cliente, salvo o que já estiver expressamente combinado.',
      '',
      '10. DADOS, FOTOS E PRIVACIDADE',
      'Dados de histórico, alergia e saúde são usados para segurança do atendimento e registro na ficha/documento da cliente, com acesso restrito à equipe, nos termos da Lei Geral de Proteção de Dados (LGPD, Lei nº 13.709/2018), inclusive por se tratar de dado sensível quando revelar saúde. Foto/vídeo de antes/depois só é usado em divulgação com autorização específica separada; este termo, sozinho, não autoriza publicar imagem da cliente.',
      '',
      '11. DESISTÊNCIA, INTERRUPÇÃO E NOVA AVALIAÇÃO',
      'Antes de aplicar o produto, a cliente pode desistir. Depois de iniciado, interromper pode exigir enxágue, neutralização ou etapa de segurança indicada pelo profissional. Se a avaliação do dia, o teste de mecha ou a condição do couro cabeludo mudar, este termo deve ser refeito/atualizado antes de novo processo — assinatura antiga não autoriza química futura automaticamente.',
      '',
      '12. ASSINATURA, CÓPIA E REGISTRO',
      'Ao assinar no app (digitando o nome completo igual ao cadastro e marcando o aceite) ou no papel, a cliente confirma que leu ou teve o conteúdo lido/explicado, entendeu os riscos, pôde perguntar e concorda com este termo. O registro fica guardado no documento da cliente no app do salão, com data e hora, e ela pode abrir, imprimir/salvar em PDF e pedir cópia. Em caso de divergência, vale o texto integral guardado neste documento.',
      'Foro e direitos: eventual conflito pode ser resolvido de forma amigável e, se necessário, no foro do domicílio da consumidora, conforme o CDC, art. 101, I, sem prejuízo de órgãos de defesa do consumidor.',
      '',
      LAWYER_NOTICE
    ];
    return {
      kind: 'responsibility_term', version: 3,
      template: 'responsibility_chemical_v3',
      title: 'Termo de responsabilidade — processo químico',
      client_name: name, procedure: procedure,
      risks_identified: risks,
      professional_recommendation: recommendation,
      chemical_history: chemicalHistory,
      allergies_health: allergies,
      strand_test: strandTest,
      sensitivity_test: sensitivityTest,
      professional_name: professional,
      text: lines.join('\n'),
      lawyer_notice: LAWYER_NOTICE,
      generated_at: new Date().toISOString()
    };
  }
  function termWhatsAppText(payload) {
    return 'ED & DU | Terapia da Beleza — Termo de responsabilidade (processo químico)\n\nOlá, ' + firstName(payload.client_name) +
      '! Antes do seu procedimento (' + payload.procedure + '), preparamos o termo com avaliação, teste de mecha, histórico químico, alergia/saúde, riscos e a decisão compartilhada. Ele está na área de documentos do seu app: leia com calma, tire dúvidas antes e assine por lá (nome completo + aceite). Você também pode imprimir/salvar em PDF em Documentos. Não assine se algo não estiver claro — chama a gente antes.';
  }

  window.EDDU_HOME_CARE = {
    CATALOG: CATALOG, SECTIONS: SECTIONS, THERAPY_NEEDS: THERAPY_NEEDS,
    buildGuidePayload: buildGuidePayload, guideWhatsAppText: guideWhatsAppText,
    buildTermPayload: buildTermPayload, termWhatsAppText: termWhatsAppText,
    LAWYER_NOTICE: LAWYER_NOTICE
  };

  /* ================= PDF real (download, identidade ED & DU) =================
     Correção 21/12/2026: "Imprimir / salvar PDF" via window.print()
     não baixava nada no celular. Agora o guia (e o orçamento, que
     reusa este construtor) gera um PDF de verdade no aparelho —
     dourado/roxo, lótus desenhada, multipágina — e baixa pelo toque,
     sem window.open (que abria about:blank). */
  function pdfClean(s) {
    return String(s == null ? '' : s)
      .replace(/[•·]/g, '-').replace(/[–—]/g, '-').replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"').replace(/…/g, '...').replace(/→/g, '->')
      .replace(/[✓✔⚠🪷💜👀✍️🖨️]/g, '').replace(/[^\x20-\xFF]/g, '?');
  }
  function pdfEscape(s) {
    return pdfClean(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }
  function pdfWrap(text, size, bold) {
    var max = Math.max(24, Math.floor(499 / (size * (bold ? 0.54 : 0.50))));
    var out = [];
    String(text || '').split('\n').forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { out.push(''); return; }
      var line = '';
      words.forEach(function (w) {
        while (w.length > max) { if (line) { out.push(line); line = ''; } out.push(w.slice(0, max)); w = w.slice(max); }
        if (line && (line + ' ' + w).length > max) { out.push(line); line = w; }
        else line = line ? line + ' ' + w : w;
      });
      if (line) out.push(line);
    });
    return out;
  }
  function lotusOps(cx, cy, scale) {
    /* Cinco pétalas em curvas de Bézier, dourado sobre o roxo. */
    var petal = function (dx, dy, w, h, shade) {
      var x = cx + dx * scale, y = cy + dy * scale;
      return shade + ' rg ' + x.toFixed(1) + ' ' + y.toFixed(1) + ' m ' +
        (x - w * scale).toFixed(1) + ' ' + (y + h * 0.55 * scale).toFixed(1) + ' ' +
        (x - w * 0.35 * scale).toFixed(1) + ' ' + (y + h * scale).toFixed(1) + ' ' +
        x.toFixed(1) + ' ' + (y + h * scale).toFixed(1) + ' c ' +
        (x + w * 0.35 * scale).toFixed(1) + ' ' + (y + h * scale).toFixed(1) + ' ' +
        (x + w * scale).toFixed(1) + ' ' + (y + h * 0.55 * scale).toFixed(1) + ' ' +
        x.toFixed(1) + ' ' + y.toFixed(1) + ' c f';
    };
    return [
      petal(-34, 0, 15, 30, '0.72 0.55 0.18'),
      petal(34, 0, 15, 30, '0.72 0.55 0.18'),
      petal(-18, 2, 14, 38, '0.83 0.66 0.25'),
      petal(18, 2, 14, 38, '0.83 0.66 0.25'),
      petal(0, 4, 15, 46, '0.95 0.80 0.38'),
      '0.83 0.66 0.25 rg ' + (cx - 42 * scale).toFixed(1) + ' ' + (cy - 4 * scale).toFixed(1) +
        ' ' + (84 * scale).toFixed(1) + ' ' + (3 * scale).toFixed(1) + ' re f'
    ].join('\n');
  }
  function buildPdf(doc) {
    doc = doc || {};
    var pages = [], ops = [], y = 0;
    var header = function () {
      ops = [
        '0.13 0.06 0.24 rg 0 756 595 86 re f',
        '0.79 0.64 0.30 rg 0 752 595 4 re f',
        lotusOps(508, 772, 0.9),
        'BT /F2 21 Tf 0.95 0.80 0.38 rg 48 802 Td (ED & DU) Tj ET',
        'BT /F1 9 Tf 1 1 1 rg 48 786 Td (T E R A P I A   D A   B E L E Z A) Tj ET',
        'BT /F1 8.5 Tf 0.88 0.80 0.95 rg 48 770 Td (Vila Romana, São Paulo - WhatsApp (11) 99210-2905) Tj ET'
      ];
      y = 716;
      if (doc.title) {
        pdfWrap(doc.title, 19, true).forEach(function (line) {
          ops.push('BT /F2 19 Tf 0.29 0.10 0.45 rg 48 ' + y + ' Td (' + pdfEscape(line) + ') Tj ET');
          y -= 24;
        });
      }
      if (doc.subtitle) {
        pdfWrap(doc.subtitle, 11, false).forEach(function (line) {
          ops.push('BT /F1 11 Tf 0.43 0.35 0.18 rg 48 ' + y + ' Td (' + pdfEscape(line) + ') Tj ET');
          y -= 15;
        });
      }
      y -= 8;
    };
    var newPage = function () { pages.push(ops); header(); };
    var ensure = function (need) { if (y - need < 64) newPage(); };
    header();
    (doc.blocks || []).forEach(function (b) {
      if (b.rule) {
        ensure(16);
        ops.push('0.79 0.64 0.30 RG 1.2 w 48 ' + y + ' m 547 ' + y + ' l S');
        y -= 16; return;
      }
      if (b.space) { y -= b.space; return; }
      if (b.h) {
        ensure(34); y -= 8;
        pdfWrap(b.h, 13.5, true).forEach(function (line) {
          ensure(20);
          ops.push('BT /F2 13.5 Tf 0.43 0.13 0.70 rg 48 ' + y + ' Td (' + pdfEscape(line) + ') Tj ET');
          y -= 18;
        });
        ops.push('0.79 0.64 0.30 rg 48 ' + (y + 4) + ' 64 2.4 re f');
        y -= 8; return;
      }
      if (b.row) {
        ensure(20);
        var left = pdfClean(b.row[0]), right = pdfClean(b.row[1]);
        var size = b.size || 11.5;
        ops.push('BT /F1 ' + size + ' Tf 0.17 0.07 0.27 rg 48 ' + y + ' Td (' + pdfEscape(left) + ') Tj ET');
        var rx = Math.max(300, 547 - right.length * size * 0.56);
        ops.push('BT /F2 ' + size + ' Tf ' + (b.gold ? '0.48 0.36 0.08' : '0.29 0.10 0.45') + ' rg ' +
          rx.toFixed(0) + ' ' + y + ' Td (' + pdfEscape(right) + ') Tj ET');
        y -= (b.big ? 24 : 18); return;
      }
      var size2 = b.size || 11, lh = Math.round(size2 * 1.42);
      pdfWrap(b.p || '', size2, !!b.bold).forEach(function (line) {
        ensure(lh + 4);
        if (line) {
          ops.push('BT /' + (b.bold ? 'F2' : 'F1') + ' ' + size2 + ' Tf ' +
            (b.color || '0.17 0.07 0.27') + ' rg 48 ' + y + ' Td (' + pdfEscape(line) + ') Tj ET');
        }
        y -= lh;
      });
      y -= (b.after == null ? 5 : b.after);
    });
    pages.push(ops);
    var total = pages.length;
    pages.forEach(function (pageOps, i) {
      pageOps.push('0.79 0.64 0.30 RG 0.8 w 48 46 m 547 46 l S');
      pageOps.push('BT /F1 8.5 Tf 0.43 0.35 0.18 rg 48 33 Td (ED & DU | Terapia da Beleza - espaço de transformação) Tj ET');
      pageOps.push('BT /F1 8.5 Tf 0.43 0.35 0.18 rg 500 33 Td (' + (i + 1) + ' / ' + total + ') Tj ET');
    });
    var objs = [];
    objs.push('<< /Type /Catalog /Pages 2 0 R >>');
    var kids = pages.map(function (_, i) { return (5 + i * 2) + ' 0 R'; }).join(' ');
    objs.push('<< /Type /Pages /Kids [' + kids + '] /Count ' + total + ' >>');
    objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    pages.forEach(function (pageOps, i) {
      var stream = pageOps.join('\n');
      objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (6 + i * 2) + ' 0 R >>');
      objs.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
    });
    var pdf = '%PDF-1.4\n', offsets = [0];
    objs.forEach(function (o, i) { offsets[i + 1] = pdf.length; pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
    var xref = pdf.length;
    pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    for (var i = 1; i < offsets.length; i++) pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    pdf += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
    var bytes = new Uint8Array(pdf.length);
    for (var j = 0; j < pdf.length; j++) bytes[j] = pdf.charCodeAt(j) & 0xff;
    return { bytes: bytes, text: pdf, pages: total, blob: new Blob([bytes], { type: 'application/pdf' }) };
  }
  function downloadPdf(result, name) {
    var url = URL.createObjectURL(result.blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  window.EDDU_PDF = { buildPdf: buildPdf, downloadPdf: downloadPdf, pdfClean: pdfClean };

  function guidePdfBlocks(payload) {
    var blocks = [{ p: 'Seu cuidado em casa, montado para o seu fio. Guarde este guia: ele faz parte do resultado.', size: 11.5 }];
    var lastCat = '';
    (payload.items || []).forEach(function (item) {
      if (item.category !== lastCat) { lastCat = item.category; blocks.push({ h: lastCat }); }
      blocks.push({ p: item.name, bold: true, size: 12, after: 2 });
      if (item.detail) blocks.push({ p: item.detail, after: 2 });
      if (item.how) blocks.push({ p: 'Como usar: ' + item.how, after: 2 });
      if (item.warning) blocks.push({ p: 'Atenção: ' + item.warning, color: '0.48 0.36 0.08', after: 2 });
      if (item.link) blocks.push({ p: 'Ver o produto (referência): ' + item.link, size: 9.5, color: '0.43 0.13 0.70' });
    });
    (payload.sections || []).forEach(function (s) {
      blocks.push({ h: s.title });
      blocks.push({ p: s.body });
    });
    if (payload.notes) {
      blocks.push({ h: 'Recado do salão para você' });
      blocks.push({ p: payload.notes });
    }
    blocks.push({ rule: true });
    blocks.push({ p: 'Dúvida sobre qualquer item? Chama a gente no WhatsApp do salão (11) 99210-2905 antes de trocar ou suspender algum produto.' });
    return blocks;
  }
  function buildGuidePdf(payload) {
    return buildPdf({
      title: 'Guia home care de ' + firstName(payload.client_name),
      subtitle: 'ED & DU | Terapia da Beleza — seu ritual de cuidado em casa',
      blocks: guidePdfBlocks(payload)
    });
  }
  function downloadGuidePdf(payload) {
    var name = 'EDDU-Guia-Home-Care-' + (firstName(payload.client_name) || 'cliente').replace(/[^\wÀ-ÿ-]+/g, '') + '.pdf';
    downloadPdf(buildGuidePdf(payload), name);
    say('PDF do guia baixado: ' + name);
  }
  window.EDDU_HOME_CARE.buildGuidePdf = buildGuidePdf;
  window.EDDU_HOME_CARE.downloadGuidePdf = downloadGuidePdf;
  window.EDDU_HOME_CARE.guidePdfBlocks = guidePdfBlocks;

  /* ================= documento bonito (identidade dourada) ================= */
  function ensureStyles() {
    if (typeof document === 'undefined' || !document.head || document.getElementById('eddu-home-care-css')) return;
    var style = document.createElement('style'); style.id = 'eddu-home-care-css';
    style.textContent =
      '.eddu-hc-doc{background:linear-gradient(180deg,#fffdf5,#fdf3d7);border:2px solid #c9a75e;border-radius:22px;padding:18px 16px;color:#2b1245;box-shadow:0 6px 16px rgba(90,65,30,.18)}' +
      '.eddu-hc-brand{font-family:Georgia,serif;font-weight:700;letter-spacing:1px;color:#7a5c14;text-align:center}' +
      '.eddu-hc-brand small{display:block;font-size:9px;letter-spacing:3px;color:#4a2358}' +
      '.eddu-hc-doc h3{font-family:Georgia,serif;color:#6e21b2;text-align:center;margin:10px 0 2px}' +
      '.eddu-hc-sub{text-align:center;color:#6d5a2e;font-size:13px;margin:0 0 12px}' +
      '.eddu-hc-cat{font-size:11px;font-weight:800;letter-spacing:1px;color:#8a6d1b;margin:14px 0 6px;text-transform:uppercase}' +
      '.eddu-hc-item{display:flex;gap:12px;background:#fff;border:1px solid #e5d3a1;border-radius:16px;padding:12px;margin:8px 0;align-items:flex-start}' +
      '.eddu-hc-item img{width:64px;height:64px;object-fit:contain;border-radius:12px;background:#fffdf5;flex:0 0 auto}' +
      '.eddu-hc-swatch{width:64px;height:64px;border-radius:12px;flex:0 0 auto;display:flex;align-items:center;justify-content:center;font-size:26px;background:linear-gradient(135deg,#fbeea9,#d4af37)}' +
      '.eddu-hc-item b{color:#2b1245}.eddu-hc-item p{margin:4px 0;font-size:14px;line-height:1.45}' +
      '.eddu-hc-warn{background:#fdf3d7;border-left:4px solid #d4af37;border-radius:8px;padding:8px 10px;font-size:13px}' +
      '.eddu-hc-link{color:#6e21b2;font-weight:700;font-size:13px}' +
      '.eddu-hc-section{background:#fff;border:1px solid #e5d3a1;border-radius:16px;padding:12px;margin:8px 0}' +
      '.eddu-hc-section h4{margin:0 0 6px;color:#6e21b2;font-family:Georgia,serif}' +
      '.eddu-hc-section p{margin:0;font-size:14px;line-height:1.55;white-space:pre-line}' +
      '.eddu-hc-term{white-space:pre-line;font-size:14px;line-height:1.6;background:#fff;border:1px solid #e5d3a1;border-radius:16px;padding:14px}' +
      '.eddu-hc-check{display:flex;gap:10px;align-items:flex-start;background:#fff;border:1px solid #e5d3a1;border-radius:14px;padding:10px 12px;margin:6px 0;cursor:pointer}' +
      '.eddu-hc-check input{width:20px;height:20px;flex:0 0 auto;margin-top:2px}' +
      '.eddu-hc-error{display:none;background:#fdecea;border:1px solid #e5a09a;color:#8c1d12;border-radius:12px;padding:10px 12px;font-weight:600;margin:10px 0}' +
      '@media print{body *{visibility:hidden}.eddu-hc-doc,.eddu-hc-doc *{visibility:visible}.eddu-hc-doc{position:absolute;inset:0;border:none;box-shadow:none}}';
    document.head.appendChild(style);
  }

  function itemHtml(item) {
    var media = item.image
      ? '<img src="' + esc(item.image) + '" alt="' + esc(item.name) + '" loading="lazy" onerror="this.outerHTML=\'<div class=&quot;eddu-hc-swatch&quot;>🪷</div>\'">'
      : '<div class="eddu-hc-swatch">🪷</div>';
    return '<div class="eddu-hc-item">' + media + '<div><b>' + esc(item.name) + '</b>' +
      (item.detail ? '<p>' + esc(item.detail) + '</p>' : '') +
      (item.how ? '<p><b>Como usar:</b> ' + esc(item.how) + '</p>' : '') +
      (item.warning ? '<p class="eddu-hc-warn">⚠️ ' + esc(item.warning) + '</p>' : '') +
      (item.link ? '<a class="eddu-hc-link" href="' + esc(item.link) + '" target="_blank" rel="noopener">Ver o produto (referência) ›</a>' : '') +
      '</div></div>';
  }
  function guideDocHtml(payload) {
    ensureStyles();
    var lastCat = '', items = '';
    (payload.items || []).forEach(function (item) {
      if (item.category !== lastCat) { lastCat = item.category; items += '<div class="eddu-hc-cat">' + esc(lastCat) + '</div>'; }
      items += itemHtml(item);
    });
    var sections = (payload.sections || []).map(function (s) {
      return '<div class="eddu-hc-section"><h4>' + esc(s.title) + '</h4><p>' + esc(s.body) + '</p></div>';
    }).join('');
    return '<div class="eddu-hc-doc"><div class="eddu-hc-brand">ED &amp; DU<small>TERAPIA DA BELEZA</small></div>' +
      '<h3>Guia home care de ' + esc(firstName(payload.client_name)) + '</h3>' +
      '<p class="eddu-hc-sub">Seu cuidado em casa, montado para o seu fio. Guarde este guia: ele faz parte do resultado.</p>' +
      items + sections +
      (payload.notes ? '<div class="eddu-hc-section"><h4>Recado do salão para você</h4><p>' + esc(payload.notes) + '</p></div>' : '') +
      '<p class="eddu-hc-sub" style="margin-top:14px">Dúvida sobre qualquer item? Chama a gente no WhatsApp do salão antes de trocar ou suspender algum produto.</p></div>';
  }
  function termDocHtml(row) {
    ensureStyles();
    var p = row.payload || {};
    var signed = row.signed_at || (p.signature && p.signature.signed_at);
    return '<div class="eddu-hc-doc"><div class="eddu-hc-brand">ED &amp; DU<small>TERAPIA DA BELEZA</small></div>' +
      '<h3>Termo de responsabilidade</h3>' +
      '<p class="eddu-hc-sub">' + (signed ? '✓ Assinado em ' + esc(new Date(signed).toLocaleString('pt-BR')) + (p.signature && p.signature.typed_name ? ' por ' + esc(p.signature.typed_name) : '') : 'Aguardando assinatura') + '</p>' +
      '<div class="eddu-hc-term">' + esc(p.text || [p.procedure ? 'Procedimento: ' + p.procedure : '', p.recommendation || '', (p.clauses || []).join('\n\n')].filter(Boolean).join('\n\n') || 'Termo registrado no documento da cliente.') + '</div></div>';
  }
  window.EDDU_HOME_CARE.guideDocHtml = guideDocHtml;
  window.EDDU_HOME_CARE.termDocHtml = termDocHtml;

  /* ================= dados / gravação no Neon ================= */
  function clients() { return (window.data && Array.isArray(window.data.clients)) ? window.data.clients : []; }
  function documents() { return (window.data && Array.isArray(window.data.terms)) ? window.data.terms : []; }
  function isClientMode() { return window.__EDDU_USER_ROLE === 'client' || !!window.__EDDU_CLIENT_PREVIEW_ID; }
  async function saveDocument(clientId, payload, status) {
    if (!window.EDDU_NEON_API || typeof window.EDDU_NEON_API.insert !== 'function') throw new Error('Conexão com o Neon indisponível agora. Entre de novo e tente outra vez — nada foi gravado.');
    var saved = await window.EDDU_NEON_API.insert('terms', {
      client_id: clientId, status: status || 'sent',
      sent_at: new Date().toISOString(), payload: payload
    });
    if (!saved || !saved.id) throw new Error('O Neon não confirmou a gravação do documento. Tente de novo — nada foi enviado.');
    return saved;
  }
  function whatsAppUrl(client, text) {
    var phone = String((client && client.phone) || '').replace(/\D/g, '');
    if (!phone) return null;
    return 'https://wa.me/55' + phone.replace(/^55/, '') + '?text=' + encodeURIComponent(text);
  }

  /* ================= tela da equipe: gerar guia / termo ================= */
  var draft = { clientId: null, customItems: [], lastPreviewPayload: null };
  function clientOptions(selectedId) {
    var list = clients().slice().sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); });
    if (!list.length) return '<option value="">Nenhuma cliente no cadastro ainda</option>';
    return '<option value="">Escolha a cliente do cadastro…</option>' + list.map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (c.id === selectedId ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    }).join('');
  }
  function checkList(items, name, labelOf, subOf) {
    return items.map(function (it) {
      return '<label class="eddu-hc-check"><input type="checkbox" name="' + name + '" value="' + esc(it.id) + '"' + (it.standard ? ' checked' : '') + '><span><b>' + esc(labelOf(it)) + '</b>' + (subOf(it) ? '<br><small>' + esc(subOf(it)) + '</small>' : '') + '</span></label>';
    }).join('');
  }
  function guideFormHtml() {
    ensureStyles();
    var lastCat = '', catalog = '';
    CATALOG.forEach(function (it) {
      if (it.category !== lastCat) { lastCat = it.category; catalog += '<div class="eddu-hc-cat">' + esc(lastCat) + '</div>'; }
      catalog += checkList([it], 'edduHcItem', function (i) { return i.name; }, function (i) { return i.detail; });
    });
    return '<h2>Gerar guia home care</h2><p class="sub">Padrão dos guias da Natália e da Cármen, dentro do app: monte, confira a prévia e envie. O guia fica guardado no documento da cliente.</p>' +
      '<div id="edduHcError" class="eddu-hc-error" role="alert"></div>' +
      '<label>Cliente (do cadastro)</label><select id="edduHcClient" style="width:100%;padding:12px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin:5px 0 10px">' + clientOptions(draft.clientId) + '</select>' +
      '<h3>Itens do catálogo padrão</h3>' + catalog +
      '<h3>Item personalizado</h3><div class="card">' +
      '<input id="edduHcCustomName" placeholder="Nome do produto/item" style="width:100%;padding:11px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin-bottom:8px">' +
      '<input id="edduHcCustomDetail" placeholder="Detalhe (embalagem, onde acha…)" style="width:100%;padding:11px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin-bottom:8px">' +
      '<textarea id="edduHcCustomHow" placeholder="Como usar" style="width:100%;min-height:64px;padding:11px;border-radius:11px;border:1px solid #dcd0e3;font:inherit"></textarea>' +
      '<button type="button" class="btn full" data-eddu-hc-add-custom>＋ Adicionar item personalizado</button>' +
      '<div id="edduHcCustomList">' + draft.customItems.map(function (c, i) { return '<p class="sub">• ' + esc(c.name) + ' <button type="button" class="btn" data-eddu-hc-del-custom="' + i + '">remover</button></p>'; }).join('') + '</div></div>' +
      '<h3>O que o fio dela precisa agora</h3>' + checkList(THERAPY_NEEDS.map(function (t) { return { id: t.id, standard: false, label: t.label }; }), 'edduHcTherapy', function (t) { return t.label; }, function () { return ''; }) +
      '<h3>Regras do guia</h3>' + checkList(SECTIONS, 'edduHcSection', function (s) { return s.title; }, function () { return ''; }) +
      '<label>Recado personalizado (opcional)</label><textarea id="edduHcNotes" style="width:100%;min-height:80px;padding:11px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin:5px 0 10px" placeholder="Ex.: Natália, seu fio respondeu bem…"></textarea>' +
      '<button type="button" class="btn full" data-eddu-hc-preview>👀 Ver prévia do guia</button>' +
      '<button type="button" class="btn full" data-eddu-hc-preview-pdf>⬇️ Baixar PDF do guia</button>' +
      '<button type="button" class="btn primary full" data-eddu-hc-save="app">✓ Salvar no documento da cliente (app)</button>' +
      '<button type="button" class="btn primary full" data-eddu-hc-save="whatsapp">💬 Salvar e enviar pelo WhatsApp</button>' +
      '<div id="edduHcPreview"></div>' +
      '<button type="button" class="btn full" onclick="openSheet(\'documents\')">← Documentos</button>';
  }
  function termFormHtml() {
    ensureStyles();
    return '<h2>Termo — processo químico</h2><p class="sub">Consentimento informado e risco compartilhado: avaliação, teste de mecha, histórico químico, alergia/saúde, riscos, recomendação e decisão da cliente. Salva no documento dela para ler e assinar no app (ou imprimir/PDF).</p>' +
      '<div id="edduHcError" class="eddu-hc-error" role="alert"></div>' +
      '<label>Cliente (do cadastro)</label><select id="edduTermClient" style="width:100%;padding:12px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin:5px 0 10px">' + clientOptions(draft.clientId) + '</select>' +
      '<label>Procedimento / transformação</label><input id="edduTermProcedure" placeholder="Ex.: descoloração + coloração" style="width:100%;padding:11px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin:5px 0 10px">' +
      '<label>Profissional responsável</label><input id="edduTermProfessional" placeholder="Ex.: Edgard" style="width:100%;padding:11px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin:5px 0 10px">' +
      '<label>Histórico químico declarado (o que ela já fez, onde e quando)</label><textarea id="edduTermChemicalHistory" style="width:100%;min-height:80px;padding:11px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin:5px 0 10px" placeholder="Ex.: coloração há 2 meses; progressiva em casa há 6 meses; nunca descoloriu"></textarea>' +
      '<label>Alergia / saúde informada</label><textarea id="edduTermAllergies" style="width:100%;min-height:64px;padding:11px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin:5px 0 10px" placeholder="Ex.: sem alergia conhecida; não gestante; couro cabeludo íntegro"></textarea>' +
      '<label>Teste de mecha</label><select id="edduTermStrandTest" style="width:100%;padding:12px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin:5px 0 10px"><option value="">Não registrado ainda</option><option>Aprovado — fio resistiu e cor respondeu como esperado</option><option>Aprovado com ressalva — resistiu, mas exige cautela/etapas</option><option>Reprovado — química suspensa até recuperar</option><option>Não indicado neste caso (registrar o motivo nos riscos)</option><option>Cliente recusou o teste (registrar nos riscos)</option></select>' +
      '<label>Teste de sensibilidade/alergia</label><select id="edduTermSensitivityTest" style="width:100%;padding:12px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin:5px 0 10px"><option value="">Não registrado ainda</option><option>Feito — sem reação no período observado</option><option>Feito — com reação (não aplicar; registrar nos riscos)</option><option>Não indicado neste caso</option><option>Cliente recusou o teste (registrar nos riscos)</option></select>' +
      '<label>Riscos identificados no fio dela (um por linha)</label><textarea id="edduTermRisks" style="width:100%;min-height:90px;padding:11px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin:5px 0 10px" placeholder="Ex.: fio fraco, sem resistência nas pontas&#10;Histórico de duas químicas nos últimos 3 meses"></textarea>' +
      '<label>Recomendação do profissional</label><textarea id="edduTermRecommendation" style="width:100%;min-height:80px;padding:11px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin:5px 0 10px" placeholder="Ex.: recomendamos recuperar o fio por cerca de 1 mês antes de transformar."></textarea>' +
      '<p class="sub">⚖️ ' + esc(LAWYER_NOTICE) + '</p>' +
      '<button type="button" class="btn full" data-eddu-term-preview>👀 Ver prévia do termo</button>' +
      '<button type="button" class="btn primary full" data-eddu-term-save="app">✓ Salvar no documento da cliente (app)</button>' +
      '<button type="button" class="btn primary full" data-eddu-term-save="whatsapp">💬 Salvar e avisar pelo WhatsApp</button>' +
      '<button type="button" class="btn full" data-eddu-print-doc>🖨️ Imprimir prévia / salvar PDF</button>' +
      '<div id="edduHcPreview"></div>' +
      '<button type="button" class="btn full" onclick="openSheet(\'documents\')">← Documentos</button>';
  }
  function refreshCustomList() {
    var host = document.getElementById('edduHcCustomList');
    if (host) host.innerHTML = draft.customItems.map(function (c, i) { return '<p class="sub">• ' + esc(c.name) + ' <button type="button" class="btn" data-eddu-hc-del-custom="' + i + '">remover</button></p>'; }).join('');
  }
  function showError(msg) {
    var box = document.getElementById('edduHcError');
    if (box) { box.textContent = msg; box.style.display = 'block'; box.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    say(msg);
  }
  function checkedValues(name) {
    return Array.prototype.slice.call(document.querySelectorAll('input[name="' + name + '"]:checked')).map(function (i) { return i.value; });
  }
  function selectedClient(selectId) {
    var sel = document.getElementById(selectId);
    var id = sel && sel.value;
    return clients().filter(function (c) { return c.id === id; })[0] || null;
  }
  function readGuideDraft() {
    var client = selectedClient('edduHcClient');
    if (!client) throw new Error('Escolha a cliente do cadastro antes de gerar o guia.');
    var payload = buildGuidePayload({
      clientName: client.name, itemIds: checkedValues('edduHcItem'),
      customItems: draft.customItems, sectionIds: checkedValues('edduHcSection'),
      therapyIds: checkedValues('edduHcTherapy'),
      notes: (document.getElementById('edduHcNotes') || {}).value || ''
    });
    if (!payload.items.length) throw new Error('Marque pelo menos um item do catálogo ou adicione um item personalizado.');
    return { client: client, payload: payload };
  }
  function readTermDraft() {
    var client = selectedClient('edduTermClient');
    if (!client) throw new Error('Escolha a cliente do cadastro antes de gerar o termo.');
    var procedure = String((document.getElementById('edduTermProcedure') || {}).value || '').trim();
    if (!procedure) throw new Error('Escreva o procedimento/transformação do termo.');
    var risks = String((document.getElementById('edduTermRisks') || {}).value || '').split('\n');
    var payload = buildTermPayload({
      clientName: client.name, procedure: procedure, risks: risks,
      recommendation: (document.getElementById('edduTermRecommendation') || {}).value || '',
      chemicalHistory: (document.getElementById('edduTermChemicalHistory') || {}).value || '',
      allergies: (document.getElementById('edduTermAllergies') || {}).value || '',
      strandTest: (document.getElementById('edduTermStrandTest') || {}).value || '',
      sensitivityTest: (document.getElementById('edduTermSensitivityTest') || {}).value || '',
      professionalName: (document.getElementById('edduTermProfessional') || {}).value || ''
    });
    return { client: client, payload: payload };
  }
  async function saveAndMaybeWhatsApp(kind, channel) {
    var read = kind === 'guide' ? readGuideDraft() : readTermDraft();
    var saved = await saveDocument(read.client.id, read.payload, 'sent');
    if (channel === 'whatsapp') {
      var text = kind === 'guide' ? guideWhatsAppText(read.payload) : termWhatsAppText(read.payload);
      var url = whatsAppUrl(read.client, text);
      if (!url) { showError('Documento salvo no app da cliente, mas ela não tem WhatsApp no cadastro. Cadastre o telefone para enviar por WhatsApp.'); return saved; }
      window.open(url, '_blank', 'noopener');
      say((kind === 'guide' ? 'Guia salvo no documento da cliente e aberto no WhatsApp.' : 'Termo salvo no documento da cliente e aviso aberto no WhatsApp.'));
    } else {
      say(kind === 'guide' ? 'Guia salvo no documento da cliente — já aparece na área de documentos dela.' : 'Termo salvo no documento da cliente — ela assina na área de documentos dela.');
    }
    if (window.EDDU_NEON_SYNC) { try { await window.EDDU_NEON_SYNC(); } catch (e) { /* documento já gravado */ } }
    return saved;
  }

  window.edduOpenHomeCare = function (clientId) {
    draft.clientId = clientId || draft.clientId || null;
    if (window.views) window.views.homeCareGuide = guideFormHtml;
    if (typeof window.openSheet === 'function') window.openSheet('homeCareGuide');
  };
  window.edduOpenResponsibilityTerm = function (clientId) {
    draft.clientId = clientId || draft.clientId || null;
    if (window.views) window.views.responsibilityTerm = termFormHtml;
    if (typeof window.openSheet === 'function') window.openSheet('responsibilityTerm');
  };

  /* ================= documentos: equipe e cliente ================= */
  function docKind(row) { return row && row.payload && row.payload.kind; }
  function docTitle(row) {
    var p = (row && row.payload) || {};
    if (docKind(row) === 'home_care_guide') return p.title || 'Guia home care';
    return p.title || 'Termo de responsabilidade';
  }
  function docStatus(row) {
    if (docKind(row) === 'home_care_guide') return 'Disponível';
    return row.signed_at ? 'Assinado' : 'Aguardando assinatura';
  }
  window.edduOpenDocument = function (id) {
    var row = documents().filter(function (d) { return d.id === id; })[0];
    if (!row) { say('Documento não encontrado. Atualize e tente de novo.'); return; }
    window.views.homeCareDocument = function () {
      var p = row.payload || {};
      var body = docKind(row) === 'home_care_guide' ? guideDocHtml(p) : termDocHtml(row);
      var sign = '';
      if (docKind(row) !== 'home_care_guide' && !row.signed_at) {
        if (window.__EDDU_USER_ROLE === 'client') {
          sign = '<div class="card"><h3>Assinar o termo</h3><p class="sub">Digite seu nome completo igual ao cadastro e marque o aceite. A assinatura fica registrada com data e hora no seu documento.</p>' +
            '<div id="edduHcError" class="eddu-hc-error" role="alert"></div>' +
            '<input id="edduSignName" placeholder="Seu nome completo" style="width:100%;padding:11px;border-radius:11px;border:1px solid #dcd0e3;font:inherit;margin-bottom:8px">' +
            '<label class="eddu-hc-check"><input type="checkbox" id="edduSignAgree"><span>Li (ou tive explicado), entendi os riscos, o teste de mecha, o histórico/alergia registrados e concordo com o termo de processo químico.</span></label>' +
            '<button type="button" class="btn primary full" data-eddu-sign-term="' + esc(row.id) + '">✍️ Assinar digitalmente</button></div>';
        } else {
          sign = '<p class="sub">A assinatura é feita pela cliente, na conta dela, em Documentos. Na pré-visualização do salão não se assina por ela.</p>';
        }
      }
      return '<h2>' + esc(docTitle(row)) + '</h2>' + body + sign +
        (docKind(row) === 'home_care_guide'
          ? '<button type="button" class="btn primary full" data-eddu-download-guide-pdf="' + esc(row.id) + '">Baixar PDF do guia</button>'
          : '<button type="button" class="btn primary full" data-eddu-download-term-pdf="' + esc(row.id) + '">⬇️ Baixar PDF do termo</button>') +
        '<button type="button" class="btn full" onclick="openSheet(\'documents\')">← Documentos</button>';
    };
    if (typeof window.openSheet === 'function') window.openSheet('homeCareDocument');
  };

  async function signTerm(id) {
    var typed = String((document.getElementById('edduSignName') || {}).value || '').trim();
    var agree = !!(document.getElementById('edduSignAgree') || {}).checked;
    if (!agree) throw new Error('Marque o aceite antes de assinar.');
    if (typed.length < 5) throw new Error('Digite seu nome completo para assinar.');
    var session = window.EDDU_NEON_REFRESH_SESSION ? await window.EDDU_NEON_REFRESH_SESSION() : null;
    var s = (session && (session.session || (session.data && session.data.session))) || session;
    var token = typeof window.EDDU_NEON_GET_ACCESS_TOKEN === 'function'
      ? await window.EDDU_NEON_GET_ACCESS_TOKEN()
      : (s && (s.token || s.access_token || s.accessToken));
    if (!token) throw new Error('Sessão não encontrada. Entre de novo para assinar.');
    var res = await fetch('/api/client/dashboard', {
      method: 'PATCH', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ action: 'sign_term', id: id, typed_name: typed, agree: true })
    });
    var out = await res.json().catch(function () { return {}; });
    if (!res.ok || !out.ok) {
      var msgs = {
        TERM_AGREE_REQUIRED: 'Marque o aceite antes de assinar.',
        TERM_TYPED_NAME_REQUIRED: 'Digite seu nome completo para assinar.',
        TERM_TYPED_NAME_MISMATCH: 'O nome digitado não é igual ao do cadastro. Confira e tente de novo.',
        TERM_NOT_FOUND: 'Termo não encontrado na sua conta.',
        TERM_ALREADY_SIGNED: 'Este termo já foi assinado.'
      };
      throw new Error(msgs[out.error] || ('Não foi possível assinar agora (' + (out.error || res.status) + '). Tente de novo.'));
    }
    say('✓ Termo assinado e registrado no seu documento.');
    if (typeof window.EDDU_CLIENT_REFRESH === 'function') await window.EDDU_CLIENT_REFRESH();
    if (typeof window.openSheet === 'function') window.openSheet('documents');
  }

  function installViews() {
    if (!window.views || window.views.__edduHomeCareInstalled) return;
    window.views.__edduHomeCareInstalled = true;
    var priorDocuments = window.views.documents;
    window.views.documents = function () {
      ensureStyles();
      if (!isClientMode()) {
        var base = typeof priorDocuments === 'function' ? priorDocuments() : '<h2>Documentos</h2>';
        var seenDoc = {};
        var recent = documents().filter(function (d) { return docKind(d); })
          .slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); })
          .filter(function (d) { var k = docKind(d) + '|' + d.client_id + '|' + docTitle(d) + '|' + String(d.created_at || '').slice(0, 10); if (seenDoc[k]) return false; seenDoc[k] = 1; return true; })
          .slice(0, 10).map(function (d) {
          var c = clients().filter(function (x) { return x.id === d.client_id; })[0];
          return '<div class="option" onclick="edduOpenDocument(\'' + esc(d.id) + '\')" style="cursor:pointer"><span><b>' + esc(docTitle(d)) + '</b><small>' + esc(c ? c.name : '') + ' · ' + esc(docStatus(d)) + (d.created_at ? ' · ' + esc(new Date(d.created_at).toLocaleDateString('pt-BR')) : '') + '</small></span><b>›</b></div>';
        }).join('');
        return base +
          '<div class="card"><h3>Guia home care e termo</h3><p class="sub">Monte o guia no padrão da casa e o termo de responsabilidade das transformações. Ficam guardados no documento da cliente.</p>' +
          '<button type="button" class="btn primary full" onclick="edduOpenHomeCare()">🪷 Gerar guia home care</button>' +
          '<button type="button" class="btn full" onclick="edduOpenResponsibilityTerm()">📄 Gerar termo — processo químico</button></div>' +
          (recent ? '<h3>Documentos gerados</h3>' + recent : '');
      }
      var previewId = window.__EDDU_CLIENT_PREVIEW_ID || null;
      var clientId = previewId || (window.__EDDU_CLIENT_DATA && window.__EDDU_CLIENT_DATA.client && window.__EDDU_CLIENT_DATA.client.id) || null;
      var mine = documents().filter(function (d) { return !clientId || d.client_id === clientId; })
        .slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
      var anamneses = (window.data && Array.isArray(window.data.anamneses)) ? window.data.anamneses.filter(function (a) { return !clientId || a.client_id === clientId; }) : [];
      var rows = anamneses.length
        ? '<div class="option" onclick="openSheet(\'clientAnamnesis\')" style="cursor:pointer"><span><b>Anamnese e histórico</b><small>Registro do atendimento · toque para abrir</small></span><b>›</b></div>' : '';
      rows += mine.map(function (d) {
        return '<div class="option" onclick="edduOpenDocument(\'' + esc(d.id) + '\')" style="cursor:pointer"><span><b>' + esc(docTitle(d)) + '</b><small>' + esc(docStatus(d)) + (d.created_at ? ' · ' + esc(new Date(d.created_at).toLocaleDateString('pt-BR')) : '') + ' · toque para abrir</small></span><b>›</b></div>';
      }).join('');
      return '<h2>Meus documentos</h2><p class="sub">Guia home care, termos e histórico do seu atendimento.</p>' +
        (rows || '<p class="sub">Você ainda não possui documentos registrados.</p>');
    };
    /* Ficha da cliente → botões diretos (equipe). */
    var priorClientFile = window.clientFile;
    if (typeof priorClientFile === 'function' && !priorClientFile.__edduHomeCare) {
      var wrapped = function (n) {
        var out = priorClientFile.apply(this, arguments);
        try {
          if (!isClientMode()) {
            var c = clients().filter(function (x) { return x.id === n || x.name === n; })[0];
            if (c) {
              draft.clientId = c.id;
              var host = document.getElementById('view');
              if (host && !host.querySelector('[data-eddu-hc-ficha]')) {
                var div = document.createElement('div');
                div.setAttribute('data-eddu-hc-ficha', '1');
                div.innerHTML = '<button type="button" class="btn primary full" onclick="edduOpenHomeCare(\'' + esc(c.id) + '\')">🪷 Gerar guia home care</button>' +
                  '<button type="button" class="btn full" onclick="edduOpenResponsibilityTerm(\'' + esc(c.id) + '\')">📄 Termo — processo químico</button>';
                host.appendChild(div);
              }
            }
          }
        } catch (e) { /* ficha original já está na tela */ }
        return out;
      };
      wrapped.__edduHomeCare = true;
      window.clientFile = wrapped;
    }
  }
  installViews();
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('DOMContentLoaded', installViews);
    document.addEventListener('click', async function (event) {
      var t = event.target && event.target.closest
        ? event.target.closest('[data-eddu-hc-add-custom],[data-eddu-hc-del-custom],[data-eddu-hc-preview],[data-eddu-hc-preview-pdf],[data-eddu-hc-save],[data-eddu-term-preview],[data-eddu-term-save],[data-eddu-sign-term],[data-eddu-print-doc],[data-eddu-download-guide-pdf],[data-eddu-download-term-pdf]')
        : null;
      if (!t) return;
      event.preventDefault();
      if (t.dataset.busy === '1') return;
      t.dataset.busy = '1';
      try {
        if (t.hasAttribute('data-eddu-hc-add-custom')) {
          var name = String((document.getElementById('edduHcCustomName') || {}).value || '').trim();
          if (!name) throw new Error('Escreva o nome do item personalizado.');
          draft.customItems.push({
            name: name,
            detail: String((document.getElementById('edduHcCustomDetail') || {}).value || '').trim(),
            how: String((document.getElementById('edduHcCustomHow') || {}).value || '').trim()
          });
          refreshCustomList();
          ['edduHcCustomName','edduHcCustomDetail','edduHcCustomHow'].forEach(function (id) { var el = document.getElementById(id); if (el) el.value = ''; });
        } else if (t.hasAttribute('data-eddu-hc-del-custom')) {
          draft.customItems.splice(Number(t.getAttribute('data-eddu-hc-del-custom')), 1);
          refreshCustomList();
        } else if (t.hasAttribute('data-eddu-hc-preview')) {
          var g = readGuideDraft();
          draft.lastPreviewPayload = g.payload;
          document.getElementById('edduHcPreview').innerHTML = '<h3>Prévia — é assim que ela vê</h3>' + guideDocHtml(g.payload) +
            '<button type="button" class="btn primary full" data-eddu-hc-preview-pdf>Baixar PDF do guia</button>';
        } else if (t.hasAttribute('data-eddu-term-preview')) {
          var tm = readTermDraft();
          document.getElementById('edduHcPreview').innerHTML = '<h3>Prévia do termo</h3>' + termDocHtml({ payload: tm.payload });
        } else if (t.hasAttribute('data-eddu-hc-save')) {
          await saveAndMaybeWhatsApp('guide', t.getAttribute('data-eddu-hc-save'));
        } else if (t.hasAttribute('data-eddu-term-save')) {
          await saveAndMaybeWhatsApp('term', t.getAttribute('data-eddu-term-save'));
        } else if (t.hasAttribute('data-eddu-sign-term')) {
          await signTerm(t.getAttribute('data-eddu-sign-term'));
        } else if (t.hasAttribute('data-eddu-hc-preview-pdf')) {
          downloadGuidePdf(draft.lastPreviewPayload || readGuideDraft().payload);
        } else if (t.hasAttribute('data-eddu-download-guide-pdf')) {
          var docRow = documents().filter(function (d) { return d.id === t.getAttribute('data-eddu-download-guide-pdf'); })[0];
          if (!docRow || !docRow.payload) throw new Error('Guia não encontrado. Atualize e tente de novo.');
          downloadGuidePdf(docRow.payload);
        } else if (t.hasAttribute('data-eddu-download-term-pdf')) {
          var termRow = documents().filter(function (d) { return d.id === t.getAttribute('data-eddu-download-term-pdf'); })[0];
          if (!termRow || !termRow.payload) throw new Error('Termo não encontrado. Atualize e tente de novo.');
          var tp = termRow.payload;
          downloadPdf(buildPdf({ title: 'Termo de responsabilidade', subtitle: 'ED & DU | Terapia da Beleza',
            blocks: [{ p: tp.text || [tp.procedure ? 'Procedimento: ' + tp.procedure : '', tp.recommendation || ''].filter(Boolean).join('\n\n') }] }),
            'EDDU-Termo-' + (firstName(tp.client_name) || 'cliente').replace(/[^\wÀ-ÿ-]+/g, '') + '.pdf');
          say('PDF do termo baixado.');
        } else if (t.hasAttribute('data-eddu-print-doc')) {
          window.print();
        }
      } catch (e) {
        showError(String((e && e.message) || e));
      } finally {
        t.dataset.busy = '';
      }
    });
  }
})();
