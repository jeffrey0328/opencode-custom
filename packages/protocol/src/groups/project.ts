import { Project } from "@opencode/schema/project"
import { AbsolutePath } from "@opencode/schema/schema"
import { Schema, SchemaGetter, Struct } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { InvalidRequestError, ProjectNotFoundError } from "../errors.js"

const root = "/api/project"
const UpdatePayload = Schema.Struct(Struct.omit(Project.UpdateInput.fields, ["projectID"]))
const BooleanFromString = Schema.Literals(["true", "false"]).pipe(
  Schema.decodeTo(Schema.Boolean, {
    decode: SchemaGetter.transform((value) => value === "true"),
    encode: SchemaGetter.transform((value): "true" | "false" => (value ? "true" : "false")),
  }),
)

export const ProjectGroup = HttpApiGroup.make("server.project")
  .add(
    HttpApiEndpoint.get("project.list", root, {
      query: Schema.Struct({
        archived: BooleanFromString.pipe(Schema.optional).annotateKey({
          description: "Set to true to include archived projects.",
        }),
      }),
      success: Schema.Array(Project.Info),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "project.list",
        summary: "List projects",
        description: "List known projects. Archived projects are excluded unless archived=true.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.patch("project.update", `${root}/:projectID`, {
      params: { projectID: Project.ID },
      payload: UpdatePayload,
      success: Project.Info,
      error: ProjectNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "project.update",
        summary: "Update project",
        description: "Update the project canonical directory, display metadata, and workspace commands.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("experimental.project.unassigned", "/api/experimental/project/unassigned", {
      success: Schema.Struct({
        directory: AbsolutePath,
        defaultDirectory: AbsolutePath,
        roots: Schema.Array(AbsolutePath),
      }),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.project.unassigned",
        summary: "Get the no-project folders",
        description:
          "Experimental: may change without compatibility guarantees. Where conversations with no project are kept on the server's computer: `directory` is the root new ones go under, `defaultDirectory` is the one used unless the user chose another, and `roots` lists every root that holds some. None of them is listed as a project.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("experimental.project.prepareUnassigned", "/api/experimental/project/unassigned", {
      success: Schema.Struct({ directory: AbsolutePath }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.project.prepareUnassigned",
        summary: "Prepare the no-project folder",
        description:
          "Experimental: may change without compatibility guarantees. Return an existing folder that a new conversation with no project can be drafted in, creating the root if missing. No conversation folder is created.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post(
      "experimental.project.createUnassigned",
      "/api/experimental/project/unassigned/conversation",
      { success: Schema.Struct({ directory: AbsolutePath }), error: InvalidRequestError },
    ).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.project.createUnassigned",
        summary: "Create a no-project conversation folder",
        description:
          "Experimental: may change without compatibility guarantees. Create a new folder under the no-project root, dated and timed, for one conversation. Create the Session in the returned directory.",
      }),
    ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "project",
      description: "Project routes.",
    }),
  )
