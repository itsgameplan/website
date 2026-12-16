# Connecting an application

The SDK is `packages/ai-telemetry`. It is not published. Its [README](../../packages/ai-telemetry/README.md) has the code for Next.js, Node servers, workers, serverless functions, streaming and an outbox.

## In Gameplan

1. Open the project, then **AI**. Answer whether the product uses AI and how complex it is.
2. Under **Deployments**, choose **Add application**: a name, an id such as `patient-assistant`, and the environment.
3. Create a key and copy it. It is shown once.
4. Under **Categories and storage**, list the features and intents the application may report.

## In the application

1. Put the endpoint and key in server variables `GAMEPLAN_TELEMETRY_URL` and `GAMEPLAN_TELEMETRY_KEY`. Never in a `NEXT_PUBLIC_` variable.
2. Report every model call, failed ones too.
3. Report `workflow.started` and `workflow.completed` or `workflow.failed`. Without endings there is no success rate.
4. Use a staging key in staging. Staging is left out of the figures unless someone selects it.

## Check

Within a minute or so the application shows "Receiving events". If it shows a refusal, the reason is beside it. "Waiting for first event" means nothing has arrived: check the key and that the server may reach Gameplan.

The SDK never throws into the application and never holds it up for long: 3 seconds per try, 8 seconds in total, then a pause.
