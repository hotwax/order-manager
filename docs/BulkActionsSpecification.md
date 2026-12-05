# Order Manager bulk actions

Selecting orders in Find orders, Unfillable, Brokering, Open, In flight, or Packed opens the selection footer. Select all includes the orders loaded on that page. The footer includes CSV export. Narrow layouts put the actions in the More actions sheet.

## Action configuration

Edit `src/config/bulkActions.json` to change the server config ID, enabled order-list routes, or CSV schema for an action. Each entry also supplies the button and activity labels. The app reads this file when built. Unfillable and Brokering share the order queue component. Each uses its own route to select actions.

The `columns` array defines header order. Each column has an OMS service input `name`, a `type` (`string`, `decimal`, or `timestamp`), and a `required` flag. The configured `rowSource` determines which order items or ship groups supply IDs and quantities. The action dialog supplies the remaining values. Optional values produce empty cells. Missing required values or invalid timestamps stop the upload.

The operator needs the permission for the action (update orders, cancel orders, or create order tasks). The existing Broker selected, Add to picklist and Ship orders controls continue to use their queue-specific workflows. The app-wide Shopify synchronization flag hides Cancel open items.

## OMS configuration

The app checks the connected instance when an operator opens an action. Both the config ID and its import service name must match. Where a configuration is missing, new actions show an explanation and disable Save. Find orders and the shared order queues retain their existing shipping-method and task workflows on those instances.

On a configured instance, confirming uploads a UTF-8 CSV with one row per eligible item or ship group. The app posts `configId` and `contentFile` to `admin/uploadDataManagerFile` and acknowledges the request when the OMS returns a log ID.

Operators select orders. Before uploading, the app reads current OMS order details and deduplicates the affected rows. Parking sends each group with approved items. Shipping methods, dates and tasks send one row per ship group. Facility release and cancellation send one row per eligible order item. Facility allocation expects approved items in virtual facilities. Operators can set any combination of Ship after, Ship by, Estimated ship date and Estimated delivery date. Blank date fields preserve each group's existing values. Add task uses the manual hold purpose internally. Operators can leave the task unassigned or choose an OMS user by name or login. The app checks that the connected task service accepts the assignee before enabling Save for an assigned task.

## Activity

The Bulk actions page (`/bulk-actions`) shows Data Manager logs for the six configurations. It refreshes while a loaded request is active. A finished request with failed records shows Completed with issues and offers the error file when the OMS provides one. The submitting operator can cancel their pending request. The OMS checks the submitter and the pending status under a row lock.

## Rollout

Install the companion OMS change before releasing this app to an instance. An instance with the earlier `UPDATE_ORDER_SHIP_DATES` configuration passes the config check, but its service accepts only Ship by. The companion branch carries matching configurations for fresh installs and upgrades. They use the sequential queue with one transaction per item or ship-group row and retain the normal entity data feeds. [OMS pull request](https://github.com/hotwax/oms/pull/1343)

Before enabling an instance, exercise each enabled action in UAT with representative orders and the intended operator permissions. Verify the resulting order and ship-group changes, a mixed-success file and its download, and pending-request cancellation. Keep item cancellation gated until the OMS-to-Shopify cancellation flow is verified.
