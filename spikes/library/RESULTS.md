# Results

300 generated comics (3.2 GB) and 4 broken ones, 4 files at once unless noted.
Every run found all 300 comics, 60 guided, and the 4 broken files.

| Device                       | Run                      | List | Open file | ZIP directory | Cover page | Thumbnail | Save | Total ms |
| ---------------------------- | ------------------------ | ---- | --------- | ------------- | ---------- | --------- | ---- | -------- |
| Windows desktop, Chrome 159  | First, just after a copy | 37   | 53        | 229           | 655        | 8132      | 73   | 9180     |
| Windows desktop, Chrome 159  | Repeat, nothing changed  | 30   | 53        | 6             | -          | -         | 95   | 188      |
| Pixel 7 Pro, Chrome Beta 161 | First, just after a copy | 2155 | 8973      | 38869         | 42815      | 12388     | 203  | 105410   |
| Pixel 7 Pro, Chrome Beta 161 | Repeat, nothing changed  | 1633 | 7388      | 309           | -          | -         | 254  | 9685     |

Saved covers: 2.05 MB for 300.

## Folder access on load

| Device                       | Where     | After                                                                         | Access  |
| ---------------------------- | --------- | ----------------------------------------------------------------------------- | ------- |
| Windows desktop, Chrome 159  | Tab       | Closing the browser                                                           | prompt  |
| Windows desktop, Chrome 159  | Tab       | Choosing constant permission, then closing the browser                        | granted |
| Windows desktop, Chrome 159  | Installed | Closing and opening the app; constant permission was already given in the tab | granted |
| Pixel 7 Pro, Chrome Beta 161 | Installed | Installing                                                                    | prompt  |
