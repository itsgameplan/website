# UI and UX review, Wave 7B

Opened in a browser with invented data at 375, 390, 768, 1024, 1366, 1440 and 1920 px. 18 addresses were checked for overflow by script. Dashboard, finance, tasks and demos were also looked at as pictures, at 1440 px; finance at 1024 and 375 px too.

| Screen | Problem | Change |
| --- | --- | --- |
| Finance | Amounts broke inside the number ("8,100,008.1 / 0 EGP") | Numbers never break; the currency may move to the next line |
| Finance | Page 1,194 px wide on a 1,024 px screen | Seven columns fit |
| Dashboard and others | Figures counted up from 0 | Right from the first paint |
| All | Slow entry of every card | About half the time, smaller movement |
| All | Bright moving line behind text | Half as strong |
| All | Pale secondary text | Clearer |
| Messages | Page buttons squeezed on a phone | They wrap |

After the changes no checked screen scrolls sideways at any size. The brand and all themes stay.

## Not done

- Redesign of the plan review, settings, intelligence or portal screens. They were checked by script, not redesigned.
- Merging the admin style sheets into fewer components and tokens.
- Review as a salesperson, manager, finance user or client, and of empty states.
- Before-and-after pictures were looked at but not stored in the repository.
