# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

from frappe.model.document import Document
from frappe.utils import flt, round_based_on_smallest_currency_fraction


class ConsoleMouldSpecification(Document):
	def validate(self):
		self._compute_derived_fields()
		self._compute_avg_blank_weight()

	def _compute_derived_fields(self):
		"""Recompute no_of_cavity_per_blank from noof_cavities / no_of_piece.
		Mirrors legacy MouldSpecification.validate() line 22.
		"""
		noof_cavities = flt(self.noof_cavities)
		no_of_piece = flt(self.no_of_piece)
		if no_of_piece:
			self.no_of_cavity_per_blank = round(noof_cavities / no_of_piece, 3)
		else:
			self.no_of_cavity_per_blank = noof_cavities

	def _compute_avg_blank_weight(self):
		"""Compute avg_blank_wtproduct_gms and one_no_qty_equal_kgs from
		blank_specifications child rows.

		Mirrors the exact legacy formula (mould_specification.py lines 35-61):

		  weighted_sum = Σ (wtpiece_avg_gms × no_of_piece)  for each blank row
		  avg_blank_wtproduct_gms = (weighted_sum - pot_residue) / noof_cavities

		Fallback when blank_specifications is empty or noof_cavities=0:
		  avg_blank_wtproduct_gms = wtpiece_avg_gms / no_of_cavity_per_blank

		one_no_qty_equal_kgs = (avg_blank_wtproduct_gms + shell_weight) / 1000
		This is the per-piece rejection weight used by the inspection chain.
		"""
		if not self.blank_specifications:
			return

		# --- recompute child row averages (mirrors legacy lines 37-43) ---
		wtpiece_sum = 0.0
		wtlift_sum = 0.0
		weighted_wt_piece_sum = 0.0

		for row in self.blank_specifications:
			row.wtlift_min_gms = round(flt(row.wtpiece_min_gms) * flt(row.no_of_piece), 3)
			row.wtlift_max_gms = round(flt(row.wtpiece_max_gms) * flt(row.no_of_piece), 3)
			if flt(row.wtpiece_min_gms) + flt(row.wtpiece_max_gms):
				row.wtpiece_avg_gms = round(
					(flt(row.wtpiece_min_gms) + flt(row.wtpiece_max_gms)) / 2, 3)
			if flt(row.wtlift_min_gms) + flt(row.wtlift_max_gms):
				row.wtlift_avg_gms = round(
					(flt(row.wtlift_min_gms) + flt(row.wtlift_max_gms)) / 2, 3)
			wtpiece_sum += flt(row.wtpiece_avg_gms)
			wtlift_sum += flt(row.wtlift_avg_gms)
			weighted_wt_piece_sum += flt(row.wtpiece_avg_gms) * flt(row.no_of_piece)

		n = len(self.blank_specifications)
		self.wtpiece_avg_gms = round(wtpiece_sum / n, 3) if n else 0.0
		self.wtlift_avg_gms = round(wtlift_sum / n, 3) if n else 0.0

		# --- compute avg_blank_wtproduct_gms (mirrors legacy lines 52-61) ---
		noof_cavities = flt(self.noof_cavities)
		pot_residue = flt(self.pot_residue)
		if noof_cavities > 0:
			numerator = max(0.0, weighted_wt_piece_sum - pot_residue)
			self.avg_blank_wtproduct_gms = round(numerator / noof_cavities, 3)
		elif flt(self.no_of_cavity_per_blank):
			self.avg_blank_wtproduct_gms = round(
				flt(self.wtpiece_avg_gms) / flt(self.no_of_cavity_per_blank), 3)

		# --- one_no_qty_equal_kgs (used by inspection chain for Kg conversion) ---
		base_gms = flt(self.avg_blank_wtproduct_gms) + flt(self.shell_weight)
		self.one_no_qty_equal_kgs = round(base_gms / 1000, 6) if base_gms > 0 else 0.0
