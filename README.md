# StudyBoard

Un tutor in italiano che spiega con voce e lavagna, a partire da una domanda, un'immagine o i tuoi appunti (file `.md` e `.txt`, per esempio le note di Obsidian).

## Usarlo da telefono, tablet o iPad

Apri https://robertofavaro.github.io/studyboard/ e inserisci la tua chiave API (vedi sotto).

## Usarlo sul PC

1. Installa [Node.js](https://nodejs.org/) e [Git](https://git-scm.com/).
2. Scarica il progetto: `git clone https://github.com/RobertoFavaro/studyboard.git`
3. Su Windows fai doppio clic su `avvia-studyboard.bat`. Sugli altri sistemi esegui `npm start`.
4. Apri http://localhost:8791

## Mettere la chiave API di Gemini

1. Vai su https://aistudio.google.com/apikey e accedi con il tuo account Google.
2. Premi **Create API key** (Crea chiave API).
3. Copia la chiave.
4. In StudyBoard apri **Impostazioni** e incollala nel campo **API key Gemini**.

La chiave resta salvata solo in quel browser: va inserita una volta su ogni dispositivo. Non condividerla e non scriverla nei file del progetto.

Il piano gratuito ha dei limiti. Se carichi file lunghi, caricane uno per volta e ricarica la pagina prima di passare al successivo.

Senza chiave puoi usare **Modalità Offline / Copia Prompt**: l'app copia il prompt, tu lo incolli in una chat AI e riporti la risposta nell'app.

## Voci

Le voci si scelgono in **Impostazioni**, alla voce **Voce del tutor**. Sono quelle del tuo dispositivo, quindi non consumano la quota di Gemini.

Su PC le voci "Natural" di Edge parlano bene in italiano: se c'è, StudyBoard usa Giuseppe. VoiceStudio funziona solo sul PC, quando è aperto.

### Scaricare una voce migliore su iPhone e iPad

1. Apri **Impostazioni** > **Accessibilità** > **Contenuto letto ad alta voce** (su alcune versioni si chiama **Leggi e pronuncia**).
2. Tocca **Voci** > **Italiano**.
3. Scegli una voce e scarica la versione **Migliorata** o **Premium**.
4. Chiudi del tutto Safari, riaprilo e scegli la voce in StudyBoard.

Safari non sempre mostra ai siti le voci scaricate: se non compare nell'elenco, usa una di quelle disponibili.

## Test

`npm test`
