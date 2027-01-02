# pager-kde

Pager to switch between different virtual desktops for KDE Plasma 6.

Click a desktop to jump to it, or hover the pager and scroll to step through
the desktops. Colours, opacity, size, spacing and margin are configurable.

## Styles

Three styles, selectable in the widget settings.

| Pills | Dots | Numbers |
| :---: | :---: | :---: |
| ![Pills style](docs/media/pill-style.gif) | ![Dots style](docs/media/dot-style.gif) | ![Numbers style](docs/media/number-style.gif) |
| Translucent dots, with the current desktop drawn as a solid white pill | Translucent dots, with the current desktop drawn as a solid white dot | Desktop numbers, with the current one coloured |

## Animations

Each style has its own animation setting, and "None" turns it off. The styles
above are shown with their default animation.

### Pills

| Orbit (default) | Liquid handoff | Spring hop |
| :---: | :---: | :---: |
| ![Pills with Orbit](docs/media/pill-style.gif) | ![Pills with Liquid handoff](docs/media/pill-liquid-handoff.gif) | ![Pills with Spring hop](docs/media/pill-spring-hop.gif) |
| **Cartwheel** | **Pulse** | **None** |
| ![Pills with Cartwheel](docs/media/pill-cartwheel.gif) | ![Pills with Pulse](docs/media/pill-pulse.gif) | ![Pills without animation](docs/media/pill-none.gif) |

### Dots

| Glide (default) | Pulse | None |
| :---: | :---: | :---: |
| ![Dots with Glide](docs/media/dot-style.gif) | ![Dots with Pulse](docs/media/dot-pulse.gif) | ![Dots without animation](docs/media/dot-none.gif) |

### Numbers

| None |
| :---: |
| ![Numbers without animation](docs/media/number-style.gif) |

## Install

```sh
kpackagetool6 -t Plasma/Applet -i package
```

Then add the "Pager" widget to a panel.

## Update

```sh
kpackagetool6 -t Plasma/Applet -u package
systemctl --user restart plasma-plasmashell.service
```

## Try it in a window

```sh
plasmawindowed com.ekmanch.pager
```

## Uninstall

```sh
kpackagetool6 -t Plasma/Applet -r com.ekmanch.pager
```
