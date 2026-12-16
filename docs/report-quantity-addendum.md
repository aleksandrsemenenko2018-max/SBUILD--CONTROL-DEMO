# №95: immutable volume addendum

An author of an approved report may propose a corrected volume (zero is allowed), with a reason. The original volume and unit are stored with the separate record. An authorized owner other than the author may accept or return it once. A retry with the same operation ID and exact data returns the same record; a changed retry is rejected.

Accepting an addendum records a reviewed fact only. It does not rewrite the original approved report, release a budget limit, amend an issued customer report, or post or reverse payment. The choice of which already-issued customer period, payroll correction and warehouse/estimate records need compensating posting requires prior review; no silent automatic financial changes are triggered. Operator rollback can hide the client addendum controls while preserving records of reviews.
