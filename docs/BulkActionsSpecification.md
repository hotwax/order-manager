# Order Manager bulk actions

Selecting orders in Find orders, Unfillable, Brokering, Open, In flight, or Packed opens the selection footer. Select all includes the orders loaded on that page. The footer includes CSV export. Narrow layouts put the actions in the More actions sheet.

## Actions by page

| Pages | Background actions |
| --- | --- |
| Find orders, Unfillable, Brokering, Open, In flight | Park orders, Change facility, Edit shipping method, Edit ship dates, Add task |
| Packed | Edit shipping method, Edit ship dates, Add task |

The operator needs the corresponding order-update or task-create permission. The existing Broker selected, Add to picklist and Ship orders controls continue to use their queue-specific workflows. The app-wide Shopify synchronization flag hides Cancel open items.

## OMS configuration

The app checks the connected instance when an operator opens an action. Where a configuration is missing, new actions show an explanation and disable Save. Find orders and the shared order queues retain their existing shipping-method and task workflows on those instances.

On a configured instance, confirming submits a JSON array with one record per distinct selected order. The app posts `configId` and `contentFile` to `admin/uploadDataManagerFile` and acknowledges the request when the OMS returns a log ID.

| Action | Data Manager configuration | Fields in addition to `orderId` |
| --- | --- | --- |
| Park orders | `UPDATE_ORDER_PARKING` | `facilityId` of the target virtual facility |
| Change facility | `UPDATE_ORDER_FACILITY` | `facilityId` of the target physical facility |
| Edit shipping method | `UPDATE_ORDER_SHIP_METHOD` | `carrierPartyId` and `shipmentMethodTypeId` |
| Edit ship dates | `UPDATE_ORDER_SHIP_DATES` | `shipByDate` as `yyyy-MM-dd HH:mm:ss` |
| Add task | `CREATE_ORDER_TASKS` | `workEffortTypeId`, `workEffortPurposeTypeId`, `workEffortName` and `description` |
| Cancel open items (gated) | `CANCEL_ORDER_ITEMS` | `reason` and an optional `comment` |

Selections are at order level. The OMS resolves the affected ship groups and items. Facility allocation expects approved items in virtual facilities. The date action edits the ship-by date on ship groups. The task picker uses the current app’s operator hold purposes.

## Activity

The Bulk actions page (`/bulk-actions`) shows Data Manager logs for the six configurations. It refreshes while a loaded request is active. A finished request with failed records shows Completed with issues and offers the error file when the OMS provides one. The submitting operator can cancel their pending request. The OMS checks the submitter and the pending status under a row lock.

## Rollout

The companion OMS branch carries matching configurations for fresh installs and upgrades. They use the sequential queue with one transaction per import record and retain the normal entity data feeds. The original backend proposal was closed. [Original OMS pull request](https://github.com/hotwax/oms/pull/962)

Before enabling an instance, exercise each enabled action in UAT with representative orders and the intended operator permissions. Verify the resulting order and ship-group changes, a mixed-success file and its download, and pending-request cancellation. Keep item cancellation gated until the OMS-to-Shopify cancellation flow is verified.
