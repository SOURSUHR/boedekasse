/// <reference path="../pb_data/types.d.ts" />

// Link til holdets Facebook-gruppe (bruges på siden "Facebook-opslag")
migrate(
  (app) => {
    const settings = app.findCollectionByNameOrId("settings")
    settings.fields.add(new URLField({ name: "facebook_group_url" }))
    app.save(settings)
  },
  (app) => {
    const settings = app.findCollectionByNameOrId("settings")
    settings.fields.removeByName("facebook_group_url")
    app.save(settings)
  },
)
