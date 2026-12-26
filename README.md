# Understudy

A phone-first AI roleplay app that runs entirely in the browser. Characters, chats and API keys are stored on your own device; messages go straight to the AI service you choose. Nothing personal is kept in this repository.

`index.html` is the whole app. To change it, edit the files in `src/` and run `node build.js`.

## Sound

`src/sound.js` turns small JSON recipes into looping backgrounds and effects with Web Audio. The chat AI picks sounds for each scene and can write new recipes. Nothing is downloaded. `voice-test/` is a separate experiment and is not used by the app.
