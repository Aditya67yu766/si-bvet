package dto

type SampleTemplateDropdownOptions struct {
	SampleModels     []string            `json:"sample_models"`
	SpecimenGroups   []string            `json:"specimen_groups"`
	SpecimensByGroup map[string][]string `json:"specimens_by_group"`
	SpeciesByGroup   map[string][]string `json:"species_by_group"`
	Preservatives    []string            `json:"preservatives"`
	Packagings       []string            `json:"packagings"`
	Sexes            []string            `json:"sexes"`
	UnitAges         []string            `json:"unit_ages"`
	Vaccinated       []string            `json:"vaccinated"`
	LocationTypes    []string            `json:"location_types"`
	SampleLocations  []string            `json:"sample_locations"`
}

type SampleTemplateDropdownRequest struct {
	TestServiceIDs  []uint                        `json:"test_service_ids"`
	DropdownOptions SampleTemplateDropdownOptions `json:"dropdown_options"`
}
