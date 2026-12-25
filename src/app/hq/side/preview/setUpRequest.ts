/** What the agent is asked for when a project does not say yet how it is shown. The person
    sees it in the message box and sends it themselves.

    The rules stand in it because the file has strict ones, and each change is a fresh folder
    without installed packages. An agent that is not told writes `vite`, which fails at once.
    `scripts/try-in-hq.sh` of HQ itself is the model. The script lies in `.bolster/`, so that
    the person is shown every change to it before it runs. */
export const SET_UP_REQUEST = `Make it possible to see this project beside our conversation while you work on it.

Write .bolster/try.json: { "run": ["bash", ".bolster/try.sh"], "url": "http://127.0.0.1:PORT" }
HQ starts "run" in the top folder, without a shell around it, and shows "url". What it starts must:
- install what is missing first, because each change begins in a fresh folder
- stay running, and end everything it started when it is ended
- listen on 127.0.0.1 only, on one fixed port, and stop with an error when that port is taken.
  Do not pick the port its tool usually takes, so that other projects can run beside it
- need no real keys and no customer data, and print what it works with
Try it once, see that the address answers, then end it again.`;
