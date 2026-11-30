# Desafio em Dupla

App do protocolo alimentar de 63 dias (6 fases) da Letícia e do Gabriel.

- Dia atual automático, refeições com todas as opções dos planos e dos e-books
- Checks por pessoa, controle de água, pesos, fotos de antes/depois e conquistas
- Lista de compras do mês (estoque x frescos), por fase, por semana e geral

Os dados ficam salvos no navegador de cada aparelho (localStorage + IndexedDB para as fotos).
Use **Progresso → Baixar backup** para guardar ou passar os dados para outro celular.

Site: https://gabrieloliveira7043-maker.github.io/desafioemdupla/

## Sincronização (Firebase)

Projeto Firebase `desafio-em-dupla` (Firestore + login anônimo). O app usa um espaço fixo da dupla
(`duplas/<id fixo>/...`): quem abre o site já entra sincronizado. Sem internet, salva no aparelho.

## Lembretes

- No app: Progresso → Lembretes → "Ativar lembretes neste aparelho" (celular e PC).
- Com o app fechado, quem envia é o workflow `.github/workflows/lembretes.yml` (a cada ~10 min),
  que entra no Google Cloud sem chave (Workload Identity Federation, pool `github`, só este repositório).
- No iPhone, o app precisa estar adicionado à Tela de Início para receber notificações.
