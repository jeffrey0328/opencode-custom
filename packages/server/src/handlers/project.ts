import { Project } from "@opencode/core/project"
import type { FSUtil } from "@opencode/util/fs-util"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { InvalidRequestError, ProjectNotFoundError } from "@opencode/protocol/errors"

const folderError = (error: FSUtil.Error) =>
  new InvalidRequestError({ message: `Could not create a folder for this conversation: ${error.message}` })

export const ProjectHandler = HttpApiBuilder.group(Api, "server.project", (handlers) =>
  handlers
    .handle("project.list", (ctx) => Project.Service.use((project) => project.list(ctx.query)))
    .handle("experimental.project.unassigned", () => Project.Service.use((project) => project.unassigned()))
    .handle("experimental.project.prepareUnassigned", () =>
      Project.Service.use((project) => project.prepareUnassigned()).pipe(
        Effect.map((directory) => ({ directory })),
        Effect.mapError(folderError),
      ),
    )
    .handle("experimental.project.createUnassigned", () =>
      Project.Service.use((project) => project.createUnassigned()).pipe(
        Effect.map((directory) => ({ directory })),
        Effect.mapError(folderError),
      ),
    )
    .handle("project.update", (ctx) =>
      Project.Service.use((project) =>
        project.update({ ...ctx.payload, projectID: ctx.params.projectID }).pipe(
          Effect.mapError(
            () =>
              new ProjectNotFoundError({
                projectID: ctx.params.projectID,
                message: `Project not found: ${ctx.params.projectID}`,
              }),
          ),
        ),
      ),
    ),
)
