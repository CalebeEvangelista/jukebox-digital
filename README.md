# EsquentaRadio · jukebox do Esquenta do Povo

O cliente escaneia o QR code, cria a conta e pede música pelo celular. O PC do balcão toca a fila nas caixas de som e a TV mostra o que está tocando e o que vem a seguir.

Roda inteiro no **Morpheus** (CasaOS) pela rede da loja. Não usa Firebase nem nenhum serviço pago.

| Tela | Endereço | Para quem |
|---|---|---|
| Cliente (celular) | `http://192.168.0.22:8097/` | Quem está na loja, no Wi-Fi |
| Balcão / ADM (PC) | `http://192.168.0.22:8097/adm` | Equipe (toca o som) |
| Telão (TV) | `http://192.168.0.22:8097/tv` | TV da loja |

## Regras da fila
- **Grátis**: entra no fim da fila, 1 a cada 5 min.
- **Topo (1 crédito)**: passa na frente das grátis, mas não garante ser a próxima.
- **Tocar agora (3 créditos)** 🛡️: corta a música atual. Só um 5 corta a dela.
- **Derrubar (5 créditos)** ⚔️: corta até quem pagou 3. Um 5 nunca corta outro 5.
- No máximo 3 pagas de 3/5 seguidas. Música de até 8 min, sem repetir em 60 min e fila de no máximo 30.
- Quando o balcão veta uma música paga, pula ela ou o vídeo dá erro, os créditos voltam sozinhos.

## Contas e créditos
- O cliente cria a conta com e-mail, senha e WhatsApp; a data de nascimento é opcional. A caixa da LGPD vem desmarcada.
- O bônus de cadastro (10 créditos) só entra depois de validar o WhatsApp: o código chega no zap, ou o balcão valida no ADM.
  Um WhatsApp só pode ter uma conta, então ninguém junta bônus com números repetidos.
- **Pix**: o cliente escolhe o valor, a tela mostra o QR com a chave Pix da loja, ele paga e mostra no caixa, e o caixa confirma em *Pagamentos*.
- **Dinheiro ou cartão**: o caixa vende os créditos pelo cliente em *Usuários > Vender créditos*.
- 1 crédito = R$ 1.

## Instalar no Morpheus (CasaOS)
1. No CasaOS: **App Store > "+" > Instalar um app personalizado > Importar** e cole `casaos/docker-compose.yml`.
   Se tiver a cópia local com a chave Pix já preenchida (`casaos/esquentaradio.local.yml`, que não vai pro GitHub), use ela.
2. Instale. O ícone **EsquentaRadio** aparece na tela do CasaOS e abre o `/adm`.
3. No primeiro acesso ao `/adm`, crie o login do dono (nome, e-mail e senha).
4. Em **Configurações**, confira a chave Pix, o endereço do app (vai no QR code) e imprima o QR.
5. Na aba **Equipe**, cadastre os funcionários com e-mail e senha.

**Atualizar:** é só reiniciar o app no CasaOS. Ele baixa a versão mais nova deste repositório.
Os dados ficam em `/DATA/AppData/esquentaradio/dados` e não se perdem.

### Opcionais (variáveis no CasaOS)
- `YOUTUBE_API_KEY`: liga a busca por nome. Sem a chave, o cliente cola o link do YouTube.
- `WHATSAPP_URL` (e `WHATSAPP_TOKEN`): ponte que recebe `POST {numero, texto}` para mandar o código de validação.
  Sem ela, o balcão valida o cadastro no ADM.

## Som no PC do balcão
O som toca dentro da página `/adm`, no Chrome do PDV. Clique em **Abrir o som** uma vez, porque o Chrome exige um clique para liberar o áudio.
Com um perfil do Chrome logado numa conta YouTube Premium, a ideia é tocar sem anúncio (ainda falta testar).
Vídeo que não deixa tocar fora do YouTube é pulado e os créditos voltam.

## Desenvolvimento
```
cd servidor
node index.js                 # http://127.0.0.1:8097 (Node 24, sem npm install)
node --test test/             # regras + ponta a ponta (cadastro, fila, Pix, tempo real)
```
- `servidor/`: Node puro + SQLite embutido (`node:sqlite`); banco em `servidor/dados/`.
- `public/`: as 3 telas (HTML/CSS/JS sem build). `public/js/base.js` é a única ponte com o servidor.
- `API.md`: o contrato entre as telas e o servidor.
- `?demo=1` em qualquer tela mostra dados fictícios sem servidor.
- `referencia/`: especificação original, mockups e plano de anúncios.
