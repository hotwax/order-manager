import vue from "eslint-plugin-vue"
import { dbConfig } from "../../eslint.config.js"

// These pickers filter rows already available to the component.
export default [
  ...dbConfig,
  {
    files: [
      "src/components/common/GeoSelectModal.vue",
      "src/components/fulfillment/FacilityModal.vue",
      "src/components/fulfillment/FacilityInventoryModal.vue",
      "src/views/Funnel.vue",
      "src/views/Settings.vue",
    ],
    plugins: { vue },
    rules: {
      "vue/no-restricted-syntax": ["error", {
        selector: "VElement[name='ion-searchbar'] > VStartTag > VAttribute[key.name.name='on']:matches([key.argument.name=/^ion-?change$/i], :has(VDirectiveKey > VIdentifier[name='enter']))",
        message: "Filter local options as the user types. Bind the query with v-model or ionInput.",
      }],
    },
  },
]
