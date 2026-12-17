# Divisor de Contas — deploy (GitHub + Render)

© Victor Ryan Severino de Morais. Todos os direitos reservados.

Servidor standalone em Node (sem dependências) do **Divisor de Contas**.
Entrega o aplicativo (build do espaço Muse `divisor-de-contas`, em
`public/`) e implementa as actions que o front chama em `POST /actions`:
rolês/contas, pessoas, itens (com quem divide) e acertos/pagamentos.
Os dados ficam num arquivo JSON local no servidor
(`data/divisor-de-contas.json`, fora do Git) e o app começa vazio.

## Rodar local
```bash
npm install
npm start
# abrir http://localhost:8787  ·  saúde: /health
```

## Subir no Render (1 vez)
1. Render → **New +** → **Web Service** → conectar o repositório GitHub
   `viryanxy-source/divisor-de-contas`.
2. Runtime **Node**, plano **Free**.
3. **Build Command:** `npm install`
4. **Start Command:** `npm start`
5. **Create Web Service** e esperar ficar **Live**. Saúde: `/health`.

## Atualizar depois
Editar o app no espaço Muse exige re-propagação: copiar o novo build para
`public/`, push no GitHub → Render → **Manual Deploy → Deploy latest
commit** → esperar **Live**. Edições no espaço não chegam sozinhas aqui.

## Avisos honestos (plano Free)
- Dorme após ~15 min sem uso; primeira abertura demora ~30-60s
  (a tela de carregamento do APK esconde essa espera).
- **Os rolês podem zerar:** eles vivem num arquivo local do servidor e o
  disco do Render Free é efêmero — restart, deploy ou troca de instância
  pode apagar o arquivo. Não é lugar pra guardar conta importante por
  muito tempo; pra isso seria preciso um banco externo (ex.: Supabase).
- Sem login: quem abrir o endereço vê e mexe nos mesmos rolês. Não
  compartilhe o link com quem não deve ver suas contas.
- Termos e Privacidade ficam em `/termos` e `/privacidade`, fora da tela
  principal do app.
