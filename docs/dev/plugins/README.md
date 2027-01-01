# Plugin documentation

Everything for writing a Folio plugin, in the order you need it. The
same pages are at [textus.md/developers](https://textus.md/developers/),
made from these files.

| Page                             | For                                                                   |
| -------------------------------- | --------------------------------------------------------------------- |
| [guide.md](guide.md)             | Start here: a plugin in five minutes, the manifest, and the API by area |
| [ui.md](ui.md)                   | The interface: four layers, five surfaces, every control, sizes and colours |
| [pages.md](pages.md)             | Webviews: Folio's controls and styles, menus, dragging, floating views |
| [permissions.md](permissions.md) | What each permission allows, and which calls and events need which     |
| [versions.md](versions.md)       | Which Folio each part of the API needs                                |
| [testing.md](testing.md)         | Checking a plugin while you write it, unit tests, end-to-end tests     |
| [publishing.md](publishing.md)   | Versions, the README and pictures, your repository, the store          |
| [reference.md](reference.md)     | Every call and type, made from [folio.d.ts](../folio.d.ts)           |
| [skill/](skill/SKILL.md)         | The same API as a skill an AI coding assistant can load                |

The manifest's schema is [folio-plugin.schema.json](../folio-plugin.schema.json);
how the plugin system works inside the app is [plugin-api.md](../plugin-api.md).
