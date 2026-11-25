"""Minimal advice inputs from the approved reference archive, never Supabase."""
from io import BytesIO
from zipfile import ZipFile
import re
import pandas as pd
from .artifacts import checked_bytes, PREPARED_SHA256, InferenceError


def reference_advice_sources(assets_dir, as_of, menu_ids):
    with ZipFile(BytesIO(checked_bytes(assets_dir / "stocksophie_prepared_v4.zip", PREPARED_SHA256))) as archive:
        def sheet(name):
            paths = [p for p in archive.namelist() if re.fullmatch(r"sheets/\d+_" + name + r"\.csv", p)]
            if len(paths) != 1:
                raise InferenceError("REFERENCE_ADVICE_SHEET_REQUIRED")
            return pd.read_csv(archive.open(paths[0]), low_memory=False)
        menus, bom, masters, stocks = [sheet(n) for n in ("menu", "bom", "sku_master", "sku")]
    day = as_of.date().isoformat()
    stocks = stocks.loc[pd.to_datetime(stocks.date, errors="raise").dt.strftime("%Y-%m-%d") == day]
    if stocks.sku_id.duplicated().any() or masters.sku_id.duplicated().any():
        raise InferenceError("REFERENCE_DUPLICATE_INVENTORY_OR_MASTER")
    menus = menus.loc[menus.sku_id.isin(menu_ids)]
    bom = bom.loc[bom.menu_sku_id.isin(menu_ids)]
    # Export only necessary fields; no POS/customer/supplier rows or future POs.
    def records(frame, mapping):
        selected = frame[list(mapping)].rename(columns=mapping).astype(object)
        return selected.where(pd.notna(selected), None).to_dict("records")
    return {
        "archiveSHA256": PREPARED_SHA256, "asOfDate": day,
        "recipeScope": "prepared_reference_only",
        "menus": records(menus, {"sku_id": "menuSkuId", "sku_name": "name"}),
        "bom": records(bom, {"menu_sku_id": "menuSkuId", "ingredient_sku_id": "ingredientSkuId", "quantity": "quantity", "uom": "unit", "unit_cost": "unitCost", "extended_cost": "extendedCost"}),
        "masters": records(masters, {"sku_id": "ingredientSkuId", "sku_name": "name", "base_unit": "baseUnit", "lead_time_days": "leadDays", "safety_days_assumed": "safetyDays", "min_order_purchase_units": "minimumPurchaseUnits", "multiplier_to_base": "packSizeBase"}),
        "inventory": records(stocks, {"date": "date", "sku_id": "ingredientSkuId", "closing_stock": "closingStock", "base_unit": "baseUnit"}),
    }
