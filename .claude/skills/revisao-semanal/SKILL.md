---
name: revisao-semanal
description: Revisão semanal dos dados das casas de oração contra o relatório oficial. Use quando Richard pedir a revisão semanal, para atualizar ou conferir a base, ver o que mudou no relatório, ou registrar que uma casa está fechada, em reforma ou com culto suspenso.
---

# Revisão semanal

Pessoas saem de casa confiando nestes dados. Na dúvida, avise "confirme antes de ir"; nunca invente nem suponha o motivo.

## 1. Coletar

A coleta roda sozinha às quintas, às 10h, no computador do Richard (Agendador de Tarefas do Windows, `scripts/weekly-task.ps1`, log em `.cache/weekly/agendada.log`). Se já houver um `relatorio-<data>.md` dos últimos 3 dias e o log terminar sem erro, pule para o passo 2. Se o log mostrar que ela ainda está rodando, não inicie outra.

Com o repositório sem mudanças pendentes em `data/`, rode em segundo plano:

```bash
npm run data:weekly
```

Lê o Brasil todo; se cair no meio, o mesmo comando continua de onde parou. O resultado fica em `.cache/weekly/relatorio-<data>.md`.

## 2. Conferir o relatório da revisão

| Seção | O que fazer |
| --- | --- |
| ATENÇÃO: queda suspeita | O site oficial pode ter respondido incompleto. Espere e rode de novo com `-- --uf=XX`. Não publique enquanto não entender a queda |
| Casas que saíram da agenda | Abra 3 a 5 no site oficial e confirme. Elas viram aviso no app automaticamente |
| Conteúdo novo no relatório oficial | O site passou a publicar algo que o app não mostra. Se for fechamento, reforma ou mudança, trate no leitor (`scripts/lib/official.mjs`) e na tela (`lib/notices.ts`) antes de publicar |
| Casas a conferir na leitura | Casa com culto que não veio na listagem: rode de novo o estado |
| Horários alterados | Confira 3 a 5 no site oficial. Muitas mudanças iguais de uma vez sugerem erro de leitura |
| Avisos manuais vencidos ou a vencer | Pergunte ao Richard se continuam valendo; renove o prazo ou apague |
| Perderam rota | Normal quando o endereço mudou. Nunca devolva a rota sem confirmação do IBGE |

Veja também a página inicial do site oficial (Comunicado Importante) em busca de algo que afete cultos ou casas.

## 3. Avisos manuais (fechada, reforma, culto suspenso)

O relatório oficial **não informa** fechamento nem reforma. Esse tipo de aviso só entra em `data/notices.json` com fonte confiável (comunicado oficial, alguém do ministério daquela casa, ou o Richard confirmando). Relato de usuário sem confirmação não basta: leve ao Richard.

```json
{
  "church": "BR-00-0000",
  "kind": "closed",
  "message": "Fechada para reforma. Os cultos estão sendo feitos em outra casa.",
  "startsOn": "AAAA-MM-DD",
  "endsOn": "AAAA-MM-DD",
  "source": "ministério local"
}
```

* `closed`: sem culto; o app mostra o aviso em vermelho e esconde a rota. `changed`: mudança temporária. `info`: outro aviso
* `endsOn` é obrigatório, no máximo 120 dias depois do início: aviso esquecido também é informação errada
* `source` aparece na tela: nunca coloque nome nem telefone de pessoa

## 4. Validar

Rode juntos: `npm run data:validate`, `npm run lint`, `npx tsc --noEmit`. Depois, `npm run build`.

## 5. Entregar

Resuma para o Richard: casas novas, casas que saíram, horários alterados, avisos novos e o que precisa da decisão dele. **Não faça commit nem push**: só publique quando ele disser "Manda pro GitHub", seguindo o `AGENTS.md`. Enquanto não for publicado, o site continua com a base antiga; diga isso.
