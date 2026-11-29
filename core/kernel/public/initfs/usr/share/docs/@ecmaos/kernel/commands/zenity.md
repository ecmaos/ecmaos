# zenity

`man @ecmaos/kernel/commands/zenity`

## Synopsis

```
zenity [--error | --warning | --info | --question | --entry | --password] [OPTION...]
```

## Description

Show a dialog on the terminal. Programs written for Linux run `/usr/bin/zenity` to tell the user something or to ask (a game engine reporting a fatal error, an installer asking to continue); here the dialog is a line or two on the program's own terminal, so it works in `ecmash`, over `connect` and from a program started on a pty.

Only the dialogs that mean the same thing as text are drawn: `--error`, `--warning` and `--info` show a message and wait for Enter; `--question` asks yes or no; `--entry` and `--password` read a line. The ones that need a window (`--file-selection`, `--calendar`, `--list`, `--progress` and the others) are refused with an exit status of 255. Without a terminal on standard input a message does not wait, a question is answered no, and an entry reads its line from standard input.

An answer goes to standard output. The exit status says which button was chosen: 0 for OK or yes, 1 for Cancel, no, or end of input, 255 for a mistake.

## Options

```
  --error, --warning, --info   show a message and wait for Enter
  --question                   ask yes or no (exit 0 for yes, 1 for no)
  --entry                      ask for a line of text (--hide-text hides it as it is typed)
  --password                   ask for a password (nothing is shown as it is typed)

  --text=TEXT                  the message or the question (\n is a newline; markup tags are dropped)
  --title=TEXT                 the title, shown before the message
  --entry-text=TEXT            the text an --entry starts with, used when Enter is pressed on an empty line
  --ok-label=TEXT, --cancel-label=TEXT   the names of the buttons, shown in a question
  --no-wrap, --no-markup, --modal, --width=N, --height=N, --icon=NAME, --window-icon=NAME,
  --timeout=N, --attach=WINDOW, --class=NAME, --name=NAME, --display=NAME   accepted and ignored
  --version                    print the version and exit
  --help                       display this help and exit
```

## Examples

```
zenity --question --text="Delete the cache?" && rm -r ~/.cache
name=$(zenity --entry --text="Your name" --entry-text=world)
zenity --error --title=Doom --text="No IWAD file was found"
```

## See also

`notify-send`, `say`
