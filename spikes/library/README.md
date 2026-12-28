# Library spike (CW-143)

Measures how a web page can find and read a folder of comics. Prototype only:
this branch is not for merging.

## Run it

From the repo root, with Node 24 and ffmpeg:

```sh
node spikes/library/make-comics.ts   # 300 comics, 3.2 GB, in spikes/library/out
pnpm --filter @cellwalker/viewer exec vite build ../../spikes/library
pnpm --filter @cellwalker/viewer exec vite preview ../../spikes/library
```

Open <http://localhost:5190/>. For an Android phone, run
`adb reverse tcp:5190 tcp:5190` first, then open the same address on the phone.
It has to be `localhost`: folder access needs a secure page. Run the command
again after the phone restarts.

Put the comics on the device's own drive. A network path, such as `\\wsl$`,
would time the network.

## Measure

1. **First scan:** Forget everything, then Pick a folder. Copy the results.
2. **Repeat scan:** Scan the saved folder again. Copy the results.
3. **Files at once:** repeat step 1 with 1, 4 and 8.
4. **Access:** close the browser fully, reopen the page, and note "Folder access
   on load". Do it again after a restart, then with the page installed.

The device keeps recently read files in memory, so only the first scan after a
restart shows the speed of its storage.
