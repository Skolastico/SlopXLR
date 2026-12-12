# SlopXLR

[English](README.md) · **Português (Portugal)**

Usa os quatro controlos de volume do **GoXLR Mini** para ajustar a música, as chamadas, os jogos e cada aplicação do Windows. Podes também afinar o microfone e escolher o que se ouve na tua transmissão.

**[Descarregar para Windows x64](https://github.com/Skolastico/SlopXLR/releases/latest)** · [Primeiros passos](#primeiros-passos) · [Guia de utilização](docs/USER_GUIDE.md) · [Novidades](CHANGELOG.md)

![Mixer do SlopXLR com os quatro faders atribuídos a Microfone, Chat, Música e Sistema e um controlo separado para os auscultadores.](docs/screenshots/mixer-pt.png)

O **Mixer** mostra o canal de cada controlo deslizante do GoXLR, também chamado fader. Seleciona o nome de um fader para mudar o canal. As imagens mostram configurações de exemplo.

## Primeiros passos

1. Instala o driver de áudio oficial do GoXLR. Fecha a GoXLR App e o GoXLR Utility se estiverem em execução.
2. Abre a [versão mais recente](https://github.com/Skolastico/SlopXLR/releases/latest) e escolhe **um** dos ficheiros na secção **Assets**.
   - **Instalador** — Abre o ficheiro que termina em `-setup.exe`. É a opção mais simples para a maioria das pessoas.
   - **Versão portátil** — Extrai todo o conteúdo de `-portable.zip` para uma pasta onde possas guardar ficheiros. Depois, abre `Open.cmd`.
3. Abre o SlopXLR. Quando a aplicação te perguntar, escolhe se queres importar as definições do GoXLR Utility ou começar de raiz.
4. Escolhe o dispositivo e o perfil. Se a interface estiver em inglês, abre **Settings → Language** e seleciona **Português**.

**Já usas o SlopXLR?** Abre **Definições → Atualizações da aplicação** ou segue o [guia de atualização manual](docs/INSTALLATION.md#updates).

**Compatibilidade** — A aplicação foi testada no GoXLR Mini. Falta testar o GoXLR de tamanho normal num dispositivo físico. As páginas de botões personalizadas e o controlo de volume por aplicação são exclusivos do Mini.

## Afinar o microfone

Abre **Microfone** e arrasta um ponto no gráfico. Move-o para a esquerda ou para a direita para escolher a frequência. Sobe ou desce o ponto para aumentar ou reduzir o ganho. No fim, seleciona **Guardar perfil do microfone**.

![Equalizador de seis bandas com pontos ajustáveis, indicador do sinal do microfone e controlo de ganho.](docs/screenshots/microphone-pt.png)

## Controlar o volume de cada aplicação

Em **Aplicações**, associa uma aplicação a cada fader. Neste exemplo, podes baixar o volume do Spotify com o fader A sem alterar o volume do Discord no fader D. O botão por baixo de cada fader silencia a aplicação correspondente.

![Exemplo de uma página com Spotify, Firefox, VLC e Discord nas posições A, B, C e D.](docs/screenshots/applications-pt.png)

[Aprende a entrar no modo Aplicações](docs/USER_GUIDE.md#entering-and-using-applications-mode).

## Escolher o que se ouve na transmissão

Em **Encaminhamento**, cada linha representa uma fonte de áudio. Marca uma caixa para enviar o som para essa saída. Para ouvires música sem a incluir na transmissão, vai à linha **Música**, marca **Auscultadores** e deixa **Stream Mix** desmarcado.

![Grelha de encaminhamento com a música ativa nos auscultadores e desativada no Stream Mix.](docs/screenshots/routing-pt.png)

## Outras formas de usar o Mini

- **Controlos** — Configura um botão para abrir um programa, mudar de perfil ou executar um atalho de teclado.
- **Sampler** — Organiza os sons em três bancos de quatro posições. Podes cortar um excerto sem alterar o ficheiro original.
- **Perfis e ficheiros** — Guarda configurações diferentes para jogos, chamadas ou transmissões.

Ao fechar a janela, o serviço continua ativo para poderes usar os botões e controlar as aplicações. Para o encerrar, sai do SlopXLR pelo ícone junto ao relógio do Windows.

Preferes a interface original? Abre **Definições → Opções avançadas → Interface anterior**.

## Documentação em inglês

- [Instalação e migração](docs/INSTALLATION.md) · [Guia de utilização](docs/USER_GUIDE.md) · [Resolução de problemas](docs/TROUBLESHOOTING.md)
- [Comparação com o GoXLR Utility](docs/COMPARISON.md) · [Testes e limitações](docs/VALIDATION.md) · [Próximos passos](ROADMAP.md)
- [Compilação e distribuição](docs/DEVELOPMENT.md) · [Como contribuir](CONTRIBUTING.md) · [Segurança](SECURITY.md)

## Créditos e licenças

[Skolastico](https://github.com/Skolastico) mantém o SlopXLR de forma independente da TC Helicon e da equipa original do GoXLR Utility.

- O serviço e a interface original vêm do [GoXLR Utility](https://github.com/GoXLR-on-Linux/goxlr-utility), na revisão `49ab4e4`.
- A janela da aplicação vem do [goxlr-utility-ui](https://github.com/FrostyCoolSlug/goxlr-utility-ui), na revisão `e71bb2e`. O código está em [ui-wrapper](ui-wrapper/).

[Licença](LICENSE) · [Licenças de terceiros](LICENSE-3RD-PARTY) · [Licença da janela](ui-wrapper/LICENSE) · [README original](README-UPSTREAM.md)
