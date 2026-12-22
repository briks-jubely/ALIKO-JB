# ALIKO-JB Workshop & Warehouse Operations

## Warehouse workflow

1. In **Warehouse → Bidhaa**, register every part or consumable with a unique SKU, category, unit, shelf/bin, reorder level, supplier, and starting unit cost.
2. In **Pokea bidhaa**, record received quantity, supplier, delivery note or PO reference, and the unit cost shown on that receipt. The balance and moving weighted unit cost update together with an immutable receiving transaction.
3. The overview flags stock at or below its reorder level. Review and place a purchase order with the supplier; purchase ordering/approval is not yet a separate feature.
4. In **Toa parts**, choose the item and quantity, and link it to the relevant work order. The transaction records who issued it, the balance after issue, and the issue value. The transaction fails if available stock is insufficient.
5. Use **Stock adjustment** only after physical stock count. Enter the counted balance and reason. The difference is written as an adjustment transaction; transaction records cannot be edited or deleted in the app.

Use one unit consistently for each SKU (for example, litres for oil and pcs for filters). Record all deliveries before issuing parts so the on-hand balance remains meaningful.

## Maintenance and workshop workflow

Drivers submit a report with the vehicle, issue category, priority, description, and contact thread. Admin triages it through: New → Triage → Awaiting parts → Scheduled → In progress → Quality check → Completed, or Cancelled.

For each work order, enter the assigned technician, bay, scheduled time, labor-hour estimate, and diagnosis/work plan. Link warehouse parts issued to the work order. Keep customer-visible updates in the report thread. Close the job only after the quality check and required maintenance record are complete.

Service intervals remain configurable per vehicle. Confirm oil, gearbox, brake, coolant, belt, filter, tire, and other intervals from that vehicle's manufacturer/service information.

## Access and rollout

Warehouse and work-order planning actions are currently admin-only; drivers can submit reports and see their own work-order updates. Technician names are recorded as assignment text; separate mechanic and warehouse staff roles/permissions have not yet been added.

The new collections require the updated local `firestore.rules` to be deployed before production users can use them. This guide and the current code changes are local until approved for GitHub/production deployment.
