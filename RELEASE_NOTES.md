# RigForge 1.0.0

Primeira versão do RigForge: estação de instrumentos e controladores ao vivo para PC,
com link direto para o LoopForge.

## Instrumento

- Cinco motores: sintetizador subtrativo, FM, baixo, bateria e sampler multiamostra.
- 34 patches de fábrica (101–802), 8 cenas e 8 macros por patch.
- Teclado QWERTY de duas oitavas, mouse, gamepad e MIDI.
- Arpejador, tiras de pitch/modulação, hold e pânico.
- Pads de bateria e edição de zonas do sampler.
- Banco de samples em IndexedDB com importação de arquivos e gravação pelo microfone.

## Link com o LoopForge

- Áudio PCM estéreo do RigForge entra na mesa pelo `WS /ws/rig` como a
  entrada “RigForge (link)”.
- Estado da mesa, transporte e gravação das 8 faixas no próprio RigForge.
- Jitter buffer de ~45 ms e compensação circular de latência nas gravações.
- Modo Palco abre as duas janelas lado a lado.

## Instalação

- Windows 10/11 64 bits.
- Instalador único (`RigForge-Setup-1.0.0.exe`), por usuário, com atalhos na
  Área de Trabalho e no menu Iniciar.
- Requer o LoopForge 1.1.0 ou mais novo para o link ao vivo.
