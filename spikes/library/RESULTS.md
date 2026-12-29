# Results

300 generated comics (3.2 GB) and 4 broken ones, 4 files at once unless noted.
Every run found all 300 comics, 60 guided, and the 4 broken files.

| Device                       | Run                                   | List | Open file | ZIP directory | Cover page | Thumbnail | Save | Total ms |
| ---------------------------- | ------------------------------------- | ---- | --------- | ------------- | ---------- | --------- | ---- | -------- |
| Windows desktop, Chrome 159  | First, just after a copy              | 37   | 53        | 229           | 655        | 8132      | 73   | 9180     |
| Windows desktop, Chrome 159  | Repeat, nothing changed               | 30   | 53        | 6             | -          | -         | 95   | 188      |
| Pixel 7 Pro, Chrome Beta 161 | First, just after a copy              | 2155 | 8973      | 38869         | 42815      | 12388     | 203  | 105410   |
| Pixel 7 Pro, Chrome Beta 161 | Repeat, nothing changed               | 1633 | 7388      | 309           | -          | -         | 254  | 9685     |
| Pixel 7 Pro, Chrome 159      | First in this browser, combined reads | 1604 | 7270      | 18529         | 21357      | 12665     | 150  | 61580    |

Saved covers: 2.05 MB for 300.

## Folder access on load

| Device                       | Where     | After                                                                         | Access  |
| ---------------------------- | --------- | ----------------------------------------------------------------------------- | ------- |
| Windows desktop, Chrome 159  | Tab       | Closing the browser                                                           | prompt  |
| Windows desktop, Chrome 159  | Tab       | Choosing constant permission, then closing the browser                        | granted |
| Windows desktop, Chrome 159  | Installed | Closing and opening the app; constant permission was already given in the tab | granted |
| Pixel 7 Pro, Chrome Beta 161 | Installed | Installing                                                                    | prompt  |
| Pixel 7 Pro, Chrome Beta 161 | Installed | Reopening the app, each time                                                  | prompt  |

## Separate and combined reads

Pixel 7 Pro, Chrome 159, the same 100 comics in this order. Times in ms.

| Reads          | Files at once | Open file | ZIP directory | Cover page | Thumbnail | Total |
| -------------- | ------------- | --------- | ------------- | ---------- | --------- | ----- |
| Separate (400) | 4             | 2427      | 11625         | 11849      | 5161      | 31062 |
| Combined (200) | 4             | 2602      | 6459          | 6746       | 5188      | 20996 |
| Combined (200) | 4             | 2632      | 5741          | 6382       | 5264      | 20020 |
| Separate (400) | 4             | 2609      | 11348         | 12087      | 5224      | 31269 |
| Combined (200) | 8             | 2482      | 5677          | 5892       | 4849      | 18899 |
| Combined (200) | 16            | 2472      | 6525          | 7240       | 5231      | 21469 |

Halving the reads cut the time spent reading by 46% and the total by 34%.
Working on more files at once made little difference.
