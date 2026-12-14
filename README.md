# RigForge

**Estação de instrumentos e controladores ao vivo para PC, com link direto para o LoopForge.**

O RigForge transforma o teclado do computador, o mouse, um gamepad ou um controlador MIDI
em um instrumento completo: sintetizador subtrativo, FM, baixo, bateria e sampler
multiamostra. O áudio é enviado ao vivo para a entrada do LoopForge, então você pode
gravar os loops como se o RigForge fosse um microfone.

Interface em português, visual de console de palco (verde-lima sobre preto), pensada para
telas de toque e para levar no backpack.

---

## Recursos

- **Cinco motores de som**
  - Sintetizador subtrativo polifônico
  - Teclas FM
  - Baixo
  - Bateria (drum kits por notas)
  - Sampler multiamostra com zonas por tecla
- **34 patches de fábrica** com códigos de 3 dígitos (101–802), organizados por categoria
- **8 cenas** para trocar patch, macros e configuração durante a apresentação
- **8 macros** por patch com nomes editáveis
- **Pads de bateria** com kit por notas e editor de zona do sampler
- **Bank de samples** em IndexedDB, com importação de arquivos, gravação pelo microfone
  e atribuição por tecla ou pad
- **Entradas**
  - Teclado QWERTY mapeado por teclas (com oitava, sustain e velocity)
  - Mouse nas teclas e nos pads
  - Gamepad (sticks para pitch/mod, botões para notas)
  - MIDI (controladores e teclados USB)
- **Arpejador** (modo, divisão, oitavas, gate)
- **Pitch bend e modulação** em tiras touch
- **Link ao vivo com o LoopForge** via WebSocket local: áudio PCM estéreo,
  estado da mesa, transporte e gravação nas 8 faixas
- **Modo Palco**: abre o LoopForge ao lado do RigForge em tela dividida
- **Interface responsiva**, alto contraste e área de toque generosa
- **Persistência** de patches, cenas e configurações no próprio computador

## Telas

| Tela | O que faz |
| --- | --- |
| **Tocar** | Teclado, macros, arpejador, tiras de pitch/mod e mini painel do link |
| **Pads** | Grade de pads de bateria e edição de cada pad |
| **Mapa** | Mapeamento de teclado, gamepad, MIDI e atalhos |
| **Banco** | Navegação de patches, banco de samples, importação e atribuição |
| **Palco** | Cenas, transporte do LoopForge, 8 faixas e Modo Palco |

## Controles rápidos

- `F1`–`F5` trocam de tela
- `Esc` pânico (desliga todas as notas)
- `Espaço` hold (segura as notas)
- `↑`/`↓` patch anterior/seguinte
- `←`/`→` oitava abaixo/acima
- Fileira inferior do teclado: `Z S X D C V G B H N J M , L . ; /`
  (do dó ao mi, duas oitavas cromáticas)
- Fileira superior: `Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P [ = ]`
- `F9` abre as configurações

O mapa completo (incluindo gamepad e MIDI) fica na tela **Mapa**.

## Link com o LoopForge

1. Instale e abra o **LoopForge** neste computador.
2. Abra o **RigForge**: o link conecta sozinho em `127.0.0.1:4700`.
3. No RigForge, o chip do link e o painel **LoopForge** mostram o estado da mesa.
4. No LoopForge, o áudio do RigForge entra como uma entrada de áudio (aparece no
   dispositivo como **RigForge (link)**). Grave nas 8 faixas normalmente.
5. Use **Modo Palco** para abrir as duas janelas lado a lado.

O RigForge também toca localmente, com baixa latência. Se você monitorar o RigForge pelo
LoopForge, cuidado com eco: ouça por um dos dois, não pelos dois.

## Instalação (Windows)

O instalador `RigForge-Setup-1.0.0.exe` instala só para o usuário atual, cria atalhos na
área de trabalho e no menu Iniciar e abre o RigForge ao terminar. Veja
[COMO_INSTALAR.txt](COMO_INSTALAR.txt) para o passo a passo.

Como o aplicativo ainda não tem certificado de assinatura, o Windows SmartScreen pode
exibir um aviso na primeira execução: clique em **Mais informações** e depois em
**Executar assim mesmo**.

## Desenvolvimento

```bash
npm install
npm run dev        # Vite em http://127.0.0.1:5174
npm run typecheck
npm run build      # gera dist/
npm run desktop    # abre a janela do Electron
npm run installer  # gera o instalador NSIS em release/
```

Stack: Vite + TypeScript + Web Audio/AudioWorklet + Electron, sem framework de UI.

## Estrutura

```
electron/   janela, servidor estático local e preload
public/     worklets e assets
src/
  core/     áudio, motores, teoria, presets, link, entradas
  ui/       telas, kit de componentes e ícones
  app.ts    controlador central
  store.ts  persistência
```

## Licença

AGPL-3.0-or-later. Veja [LICENSE](LICENSE).
