# Marca do Bizu (novo design)

- `logo.svg`: logo em vetor, redesenhada a partir da logo.png do pacote de design (113 x 140).
- `icon.svg`: ícone com fundo escuro (#0B0B10) e brilho roxo, usado em web/app/icon.svg.
- `icone-1024.png`: ícone do iPhone (sem transparência), igual ao de ios/App/Assets.xcassets.
- `play-512.png`: ícone para a ficha da Google Play (enviar junto com a publicação do novo design).
- `gerar-icones.js`: gera tudo de novo (`node gerar-icones.js <pasta>`, precisa do playwright e do Chrome).

No Android o ícone adaptativo usa `drawable/ic_launcher_logo.xml` (logo em vetor),
`drawable-nodpi/ic_launcher_fundo.png` (fundo) e `drawable/ic_launcher_foreground.xml` (silhueta do ícone temático).
