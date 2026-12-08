"""Source-bound narrated lesson video: numbered page lines → checked narration → Piper audio → MP4.

Every spoken sentence is tied to a page of the course material and passed the deterministic
`claim_check`; a sentence that fails is dropped. The highlighted line of a scene is a line that
really exists on the page: the model only returns a line NUMBER, never text or coordinates.
"""
